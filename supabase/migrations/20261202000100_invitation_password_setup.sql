-- Supabase assigns a temporary password before confirming a new invite. Only a
-- password change made after confirmation should complete the portal's setup.
create function public.record_shortlist_invited_password() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || '{"shortlist_password_set":true}'::jsonb;
  return new;
end;
$$;

revoke execute on function public.record_shortlist_invited_password() from public, anon, authenticated;
create trigger record_shortlist_invited_password before update of encrypted_password on auth.users
  for each row when (old.email_confirmed_at is not null and new.invited_at is not null
    and old.encrypted_password is distinct from new.encrypted_password)
  execute function public.record_shortlist_invited_password();

create or replace function public.shortlist_invitation_details(p_id uuid)
returns table (workspace text, role text, needs_password boolean)
language sql stable security definer set search_path = '' as $$
  select c.name, i.role, coalesce(u.encrypted_password, '') = '' or
    (u.invited_at is not null and (u.raw_app_meta_data ->> 'shortlist_password_set') is distinct from 'true')
  from public.workspace_invitations i
  join public.clients c on c.id = i.client_id
  join auth.users u on u.id = (select auth.uid()) and lower(u.email) = i.email
  where i.id = p_id and u.email_confirmed_at is not null
    and i.revoked_at is null and i.accepted_at is null and i.expires_at > now();
$$;

create or replace function public.accept_shortlist_invitation(p_id uuid) returns void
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
    and (u.invited_at is null or (u.raw_app_meta_data ->> 'shortlist_password_set') is not distinct from 'true')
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
