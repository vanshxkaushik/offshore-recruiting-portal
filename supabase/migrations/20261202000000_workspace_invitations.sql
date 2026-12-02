create table public.workspace_invitations (
  id uuid primary key,
  client_id text not null references public.clients(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
  display_name text not null check (length(btrim(display_name)) between 1 and 100),
  role text not null check (role in ('recruiter', 'client')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  revoked_at timestamptz,
  accepted_at timestamptz
);

-- Supabase issues email tokens per address, so avoid sending competing invitations.
create unique index one_pending_workspace_invitation_per_email
  on public.workspace_invitations (email) where revoked_at is null and accepted_at is null;

alter table public.workspace_invitations enable row level security;
revoke all on public.workspace_invitations from public, anon, authenticated;
grant all on public.workspace_invitations to service_role;

create function public.shortlist_invitation_details(p_id uuid)
returns table (workspace text, role text, needs_password boolean)
language sql stable security definer set search_path = '' as $$
  select c.name, i.role, coalesce(u.encrypted_password, '') = ''
  from public.workspace_invitations i
  join public.clients c on c.id = i.client_id
  join auth.users u on u.id = (select auth.uid()) and lower(u.email) = i.email
  where i.id = p_id and u.email_confirmed_at is not null
    and i.revoked_at is null and i.accepted_at is null and i.expires_at > now();
$$;

create function public.accept_shortlist_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  invitation public.workspace_invitations%rowtype;
  recipient uuid := auth.uid();
begin
  select i.* into invitation
  from public.workspace_invitations i
  join auth.users u on u.id = recipient and lower(u.email) = i.email
  where i.id = p_id and u.email_confirmed_at is not null
    and coalesce(u.encrypted_password, '') <> ''
    and i.revoked_at is null and i.accepted_at is null and i.expires_at > now()
  for update of i;
  if not found then
    raise exception 'Invitation unavailable' using errcode = 'P0002';
  end if;

  -- A pending invitation cannot override an existing role or restore revoked access.
  insert into public.memberships (user_id, client_id, role, display_name, email)
    values (recipient, invitation.client_id, invitation.role, invitation.display_name, invitation.email);
  update public.workspace_invitations set accepted_at = now() where id = p_id;
end;
$$;

revoke execute on function public.shortlist_invitation_details(uuid), public.accept_shortlist_invitation(uuid) from public, anon, authenticated;
grant execute on function public.shortlist_invitation_details(uuid), public.accept_shortlist_invitation(uuid) to authenticated;
