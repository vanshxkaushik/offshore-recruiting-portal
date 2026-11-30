alter table public.memberships add column enabled boolean not null default true;
alter table public.jobs add column archived_at timestamptz;
alter table public.candidates add column archived_at timestamptz;
alter table public.submissions add column archived_at timestamptz;

create table public.notification_reads (
  user_id uuid references auth.users(id) on delete cascade,
  event_id bigint references public.submission_events(id) on delete cascade,
  primary key (user_id, event_id)
);
alter table public.notification_reads enable row level security;
revoke all on public.notification_reads from public, anon, authenticated;

alter policy own_memberships on public.memberships using (user_id = (select auth.uid()) and enabled);

alter function public.change_shortlist(text, jsonb) rename to change_shortlist_v1;
revoke execute on function public.change_shortlist_v1(text, jsonb) from public, anon, authenticated;

create function public.change_shortlist(p_job_id text, p_command jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  user_key uuid := auth.uid();
  member_role text;
  job_archived_at timestamptz;
  candidate_archived_at timestamptz;
  operation text := p_command ->> 'kind';
begin
  select m.role, j.archived_at into member_role, job_archived_at
    from public.jobs j join public.memberships m on m.client_id = j.client_id
    where j.id = p_job_id and m.user_id = user_key and m.enabled for share of j, m;
  if not found then raise exception 'Workspace unavailable' using errcode = 'P0002'; end if;

  if operation = 'readNotification' then
    if member_role <> 'recruiter' then raise exception 'Recruiter permission required' using errcode = '42501'; end if;
    insert into public.notification_reads (user_id, event_id)
      select user_key, e.id from public.submission_events e join public.jobs j on j.id = e.job_id
      join public.memberships m on m.client_id = j.client_id and m.user_id = user_key
      where m.enabled and m.role = 'recruiter' and e.job_id = (p_command ->> 'jobId')
        and e.candidate_id = (p_command ->> 'candidateId') and e.id = (p_command ->> 'version')::bigint
        and e.actor = 'client' and e.title in ('Client asked a question', 'Client requested an interview')
      on conflict do nothing;
    return;
  end if;

  if job_archived_at is not null then raise exception 'Job archived' using errcode = '55000'; end if;
  if operation = 'submit' and jsonb_typeof(p_command -> 'ids') = 'array' then
    perform 1 from public.candidates c where c.job_id = p_job_id
      and c.id in (select jsonb_array_elements_text(p_command -> 'ids')) order by c.id for share;
    if exists (select 1 from public.candidates c where c.job_id = p_job_id and c.archived_at is not null
      and c.id in (select jsonb_array_elements_text(p_command -> 'ids'))) then
      raise exception 'Candidate archived' using errcode = '55000';
    end if;
  elsif operation in ('note', 'decision') then
    select archived_at into candidate_archived_at from public.candidates
      where job_id = p_job_id and id = (p_command ->> 'id') for share;
    if candidate_archived_at is not null then raise exception 'Candidate archived' using errcode = '55000'; end if;
  end if;
  perform public.change_shortlist_v1(p_job_id, p_command);
end;
$$;
revoke execute on function public.change_shortlist(text, jsonb) from public, anon;
grant execute on function public.change_shortlist(text, jsonb) to authenticated;

create function public.shortlist_notifications() returns table (
  "jobId" text, "jobTitle" text, "candidateId" text, "candidateName" text, version bigint, title text, at timestamptz, message text, read boolean
) language sql stable security definer set search_path = '' as $$
  select e.job_id, j.title, e.candidate_id, (c.profile ->> 'name'), e.id, e.title, e.happened_at, e.message, (r.event_id is not null)
  from public.submission_events e join public.jobs j on j.id = e.job_id
  join public.candidates c on c.job_id = e.job_id and c.id = e.candidate_id
  join public.memberships m on m.client_id = j.client_id
  left join public.notification_reads r on r.user_id = m.user_id and r.event_id = e.id
  where m.user_id = auth.uid() and m.enabled and m.role = 'recruiter'
    and e.actor = 'client' and e.title in ('Client asked a question', 'Client requested an interview')
  order by r.event_id is not null, e.happened_at desc, e.id desc limit 50;
$$;
revoke execute on function public.shortlist_notifications() from public, anon;
grant execute on function public.shortlist_notifications() to authenticated;

create or replace function public.add_shortlist_candidate(p_job_id text, p_profile jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  candidate_key text := p_profile ->> 'id';
begin
  perform 1 from public.jobs where id = p_job_id and archived_at is null for update;
  if not found then raise exception 'Active job unavailable' using errcode = '55000'; end if;
  insert into public.candidates (job_id, id, position, profile)
    select p_job_id, candidate_key, coalesce(max(position), 0) + 1, p_profile
    from public.candidates where job_id = p_job_id;
  insert into public.submissions (job_id, candidate_id, note) values (p_job_id, candidate_key, '');
end;
$$;

create function public.update_shortlist_candidate(p_job_id text, p_profile jsonb, p_archived boolean) returns void
language plpgsql set search_path = '' as $$
declare
  candidate_key text := p_profile ->> 'id';
  updated_archive timestamptz;
begin
  update public.candidates set profile = p_profile,
    archived_at = case when p_archived then coalesce(archived_at, now()) else null end
    where job_id = p_job_id and id = candidate_key returning archived_at into updated_archive;
  if not found then raise exception 'Candidate unavailable' using errcode = 'P0002'; end if;
  update public.submissions set archived_at = updated_archive,
    public_profile = case when status = 'draft' then null else p_profile end
    where job_id = p_job_id and candidate_id = candidate_key;
end;
$$;
revoke execute on function public.update_shortlist_candidate(text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.update_shortlist_candidate(text, jsonb, boolean) to service_role;
