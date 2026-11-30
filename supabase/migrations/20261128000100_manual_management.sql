create table public.portal_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.portal_admins enable row level security;
revoke all on public.portal_admins from public, anon, authenticated;
grant select on public.portal_admins to authenticated;
grant all on public.portal_admins to service_role;
create policy own_admin_record on public.portal_admins for select to authenticated
  using (user_id = (select auth.uid()));

alter table public.memberships add column email text;
alter table public.submissions drop constraint submissions_note_check;
alter table public.submissions add constraint valid_screening_note
  check (length(note) <= 1000 and (status = 'draft' or length(btrim(note)) > 0));

create function public.provision_shortlist_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  assignment jsonb := new.raw_app_meta_data -> 'shortlist_membership';
begin
  if assignment is not null then
    insert into public.memberships (user_id, client_id, role, display_name, email)
      values (new.id, assignment ->> 'workspace_id', assignment ->> 'role', assignment ->> 'display_name', new.email);
  end if;
  return new;
end;
$$;

revoke execute on function public.provision_shortlist_membership() from public, anon, authenticated;
create trigger provision_shortlist_membership after insert on auth.users
  for each row execute function public.provision_shortlist_membership();

create function public.add_shortlist_candidate(p_job_id text, p_profile jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  candidate_id text := p_profile ->> 'id';
begin
  perform 1 from public.jobs where id = p_job_id for update;
  if not found then raise exception 'Job unavailable' using errcode = 'P0002'; end if;
  insert into public.candidates (job_id, id, position, profile)
    select p_job_id, candidate_id, coalesce(max(position), 0) + 1, p_profile
    from public.candidates where job_id = p_job_id;
  insert into public.submissions (job_id, candidate_id, note) values (p_job_id, candidate_id, '');
end;
$$;

revoke execute on function public.add_shortlist_candidate(text, jsonb) from public, anon, authenticated;
grant execute on function public.add_shortlist_candidate(text, jsonb) to service_role;
