create table public.clients (
  id text primary key,
  name text not null,
  time_zone text not null
);

create table public.memberships (
  user_id uuid references auth.users(id) on delete cascade,
  client_id text references public.clients(id) on delete cascade,
  role text not null check (role in ('recruiter', 'client')),
  display_name text not null,
  primary key (user_id, client_id)
);

create table public.jobs (
  id text primary key,
  client_id text not null references public.clients(id) on delete cascade,
  title text not null,
  code text not null,
  requirements jsonb not null check (jsonb_typeof(requirements) = 'array')
);

create table public.candidates (
  job_id text references public.jobs(id) on delete cascade,
  id text,
  position integer not null,
  profile jsonb not null check (jsonb_typeof(profile) = 'object'),
  internal_note text not null default '' check (length(internal_note) <= 1000),
  primary key (job_id, id)
);

create table public.submissions (
  job_id text,
  candidate_id text,
  note text not null check (length(btrim(note)) between 1 and 1000),
  status text not null default 'draft' check (status in ('draft', 'review', 'clarification', 'interview', 'arranged', 'passed')),
  due_at timestamptz,
  public_profile jsonb,
  check ((public_profile is null) = (status = 'draft')),
  check ((due_at is not null) = (status in ('review', 'clarification', 'interview'))),
  primary key (job_id, candidate_id),
  foreign key (job_id, candidate_id) references public.candidates(job_id, id) on delete cascade
);

create table public.submission_events (
  id bigint generated always as identity primary key,
  job_id text not null,
  candidate_id text not null,
  actor text not null check (actor in ('recruiter', 'client')),
  actor_user_id uuid references auth.users(id) on delete set null,
  title text not null,
  happened_at timestamptz not null default now(),
  message text check (length(message) <= 1000),
  foreign key (job_id, candidate_id) references public.submissions(job_id, candidate_id) on delete cascade
);

create index jobs_by_client on public.jobs(client_id);
create index submission_event_history on public.submission_events(job_id, candidate_id, id);

alter table public.clients enable row level security;
alter table public.memberships enable row level security;
alter table public.jobs enable row level security;
alter table public.candidates enable row level security;
alter table public.submissions enable row level security;
alter table public.submission_events enable row level security;

revoke all on public.clients, public.memberships, public.jobs, public.candidates, public.submissions, public.submission_events from public, anon, authenticated;
grant select on public.clients, public.memberships, public.jobs, public.candidates, public.submissions, public.submission_events to authenticated;
grant all on public.clients, public.memberships, public.jobs, public.candidates, public.submissions, public.submission_events to service_role;
grant usage, select on sequence public.submission_events_id_seq to service_role;

create policy own_memberships on public.memberships for select to authenticated
  using (user_id = (select auth.uid()));

create policy visible_clients on public.clients for select to authenticated
  using (exists (select 1 from public.memberships m where m.client_id = clients.id and m.user_id = (select auth.uid())));

create policy visible_jobs on public.jobs for select to authenticated
  using (exists (select 1 from public.memberships m where m.client_id = jobs.client_id and m.user_id = (select auth.uid())));

create policy recruiter_candidates on public.candidates for select to authenticated
  using (exists (
    select 1 from public.jobs j join public.memberships m on m.client_id = j.client_id
    where j.id = candidates.job_id and m.user_id = (select auth.uid()) and m.role = 'recruiter'
  ));

create policy visible_submissions on public.submissions for select to authenticated
  using (exists (
    select 1 from public.jobs j join public.memberships m on m.client_id = j.client_id
    where j.id = submissions.job_id and m.user_id = (select auth.uid())
      and (m.role = 'recruiter' or submissions.status <> 'draft')
  ));

create policy visible_events on public.submission_events for select to authenticated
  using (exists (
    select 1 from public.submissions s where s.job_id = submission_events.job_id and s.candidate_id = submission_events.candidate_id
  ));

create function public.change_shortlist(p_job_id text, p_command jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_user_id uuid := auth.uid();
  member_role text;
  operation text := p_command ->> 'kind';
  target_id text := p_command ->> 'id';
  requested_action text := p_command ->> 'action';
  detail text := nullif(btrim(p_command ->> 'message'), '');
  shared_note text := btrim(p_command ->> 'note');
  private_note text := btrim(p_command ->> 'internalNote');
  existing public.submissions%rowtype;
  profile jsonb;
  event_count bigint;
  from_status text;
  to_status text;
  allowed_role text;
  event_title text;
  event_time timestamptz := now();
  due timestamptz := event_time + interval '48 hours';
begin
  select m.role into member_role from public.jobs j
    join public.memberships m on m.client_id = j.client_id
    where j.id = p_job_id and m.user_id = current_user_id;
  if not found then raise exception 'Workspace unavailable' using errcode = 'P0002'; end if;

  if operation in ('submit', 'note') and member_role <> 'recruiter' then
    raise exception 'Recruiter permission required' using errcode = '42501';
  end if;

  if operation = 'submit' then
    if jsonb_typeof(p_command -> 'ids') is distinct from 'array' then
      raise exception 'A candidate list is required' using errcode = '22023';
    end if;
    if jsonb_array_length(p_command -> 'ids') not between 1 and 100 then
      raise exception 'Candidate list length is invalid' using errcode = '22023';
    end if;
    for existing in
      select s.* from public.submissions s
      where s.job_id = p_job_id and s.status = 'draft'
        and s.candidate_id in (select jsonb_array_elements_text(p_command -> 'ids'))
      order by s.candidate_id for update
    loop
      select jsonb_build_object('id', c.id, 'name', c.profile -> 'name', 'initials', c.profile -> 'initials',
        'color', c.profile -> 'color', 'title', c.profile -> 'title', 'experience', c.profile -> 'experience',
        'location', c.profile -> 'location', 'skills', c.profile -> 'skills') into profile
      from public.candidates c where c.job_id = p_job_id and c.id = existing.candidate_id;
      update public.submissions set status = 'review', due_at = due, public_profile = profile
        where job_id = p_job_id and candidate_id = existing.candidate_id;
      insert into public.submission_events (job_id, candidate_id, actor, actor_user_id, title, happened_at)
        values (p_job_id, existing.candidate_id, member_role, current_user_id, 'Candidate submitted', event_time);
    end loop;
    return;
  end if;

  if operation not in ('note', 'decision') or operation is null or target_id is null then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;

  select s.* into existing from public.submissions s
    where s.job_id = p_job_id and s.candidate_id = target_id
      and (member_role = 'recruiter' or s.status <> 'draft') for update;
  if not found then raise exception 'Submission unavailable' using errcode = 'P0002'; end if;

  if operation = 'note' then
    if existing.status <> 'draft' then raise exception 'Only draft notes can be edited' using errcode = '40001'; end if;
    if shared_note is null or length(shared_note) not between 1 and 1000 or private_note is null or length(private_note) > 1000 then
      raise exception 'Invalid screening notes' using errcode = '22023';
    end if;
    update public.submissions set note = shared_note where job_id = p_job_id and candidate_id = target_id;
    update public.candidates set internal_note = private_note where job_id = p_job_id and id = target_id;
    return;
  end if;

  select transition.actor, transition.old_status, transition.new_status, transition.title
    into allowed_role, from_status, to_status, event_title
    from (values
      ('interview', 'client', 'review', 'interview', 'Client requested an interview'),
      ('question', 'client', 'review', 'clarification', 'Client asked a question'),
      ('pass', 'client', 'review', 'passed', 'Client passed on the candidate'),
      ('reply', 'recruiter', 'clarification', 'review', 'Recruiter replied'),
      ('arrange', 'recruiter', 'interview', 'arranged', 'Recruiter arranged the interview')
    ) as transition(action, actor, old_status, new_status, title) where transition.action = requested_action;
  if not found or jsonb_typeof(p_command -> 'version') is distinct from 'number' or length(detail) > 1000
    or (requested_action in ('question', 'reply') and detail is null) then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  if member_role <> allowed_role then raise exception 'Action unavailable for this role' using errcode = '42501'; end if;
  select count(*) into event_count from public.submission_events e where e.job_id = p_job_id and e.candidate_id = target_id;
  if existing.status <> from_status or event_count <> (p_command ->> 'version')::numeric then
    raise exception 'Submission changed' using errcode = '40001';
  end if;

  update public.submissions set status = to_status,
    due_at = case when to_status in ('review', 'clarification', 'interview') then due else null end
    where job_id = p_job_id and candidate_id = target_id;
  insert into public.submission_events (job_id, candidate_id, actor, actor_user_id, title, happened_at, message)
    values (p_job_id, target_id, member_role, current_user_id, event_title, event_time, detail);
end;
$$;

revoke execute on function public.change_shortlist(text, jsonb) from public, anon;
grant execute on function public.change_shortlist(text, jsonb) to authenticated;
