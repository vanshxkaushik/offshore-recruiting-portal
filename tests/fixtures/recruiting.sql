-- Fixtures for the embedded PostgreSQL tests only.
begin;

do $$
begin
  if (select count(*) from auth.users where email in ('recruiter@shortlist.test', 'client@shortlist.test', 'second-client@shortlist.test')) <> 3 then
    raise exception 'Create all three sample users in Supabase Auth before running the seed.';
  end if;
end;
$$;

insert into public.clients (id, name, time_zone) values
  ('meridian', 'Meridian Systems', 'America/New_York'),
  ('harbor', 'Harbor Labs', 'America/Chicago') on conflict do nothing;

insert into public.memberships (user_id, client_id, role, display_name)
  select u.id, assignment.client_id, assignment.role, assignment.name
  from auth.users u join (values
    ('recruiter@shortlist.test', 'meridian', 'recruiter', 'Aditi Shah'),
    ('client@shortlist.test', 'meridian', 'client', 'Jordan Lee'),
    ('second-client@shortlist.test', 'harbor', 'client', 'Sam Rivera')
  ) as assignment(email, client_id, role, name) on u.email = assignment.email
  on conflict do nothing;

insert into public.jobs (id, client_id, title, code, requirements) values
  ('eng-024', 'meridian', 'Java Backend Engineer', 'ENG-024', '[
    ["Java and Spring Boot", "Build and maintain production backend services and REST APIs."],
    ["AWS experience", "Describe a production deployment and the candidate''s own contribution."],
    ["U.S. Eastern overlap", "Confirm at least four hours of overlap with the client team."]
  ]'),
  ('eng-031', 'harbor', 'Platform Engineer', 'ENG-031', '[["Cloud infrastructure", "Maintain production applications and deployment pipelines."]]')
  on conflict do nothing;

insert into public.candidates (job_id, id, position, profile, internal_note) values
  ('eng-024','maya',1,'{"id":"maya","name":"Maya Rao","initials":"MR","color":"peach","title":"Senior Backend Engineer","experience":"7 years","location":"Bengaluru","skills":["Java","Spring Boot","AWS"]}','Internal: check compensation alignment before the interview.'),
  ('eng-024','arjun',2,'{"id":"arjun","name":"Arjun Mehta","initials":"AM","color":"lavender","title":"Java Backend Engineer","experience":"5 years","location":"Pune","skills":["Java","Spring Boot","Kafka"]}',''),
  ('eng-024','sofia',3,'{"id":"sofia","name":"Sofia D’Souza","initials":"SD","color":"mint","title":"Backend Engineer","experience":"6 years","location":"Mumbai","skills":["Java","AWS","PostgreSQL"]}',''),
  ('eng-024','rohan',4,'{"id":"rohan","name":"Rohan Kapoor","initials":"RK","color":"blue","title":"Java Software Engineer","experience":"6 years","location":"Noida","skills":["Java","Spring Boot","Docker"]}',''),
  ('eng-024','priya',5,'{"id":"priya","name":"Priya Nair","initials":"PN","color":"sand","title":"Software Engineer","experience":"4 years","location":"Hyderabad","skills":["Java","PostgreSQL","REST APIs"]}',''),
  ('eng-031','nina',1,'{"id":"nina","name":"Nina Patel","initials":"NP","color":"peach","title":"Platform Engineer","experience":"7 years","location":"Bengaluru","skills":["Java","Spring Boot","AWS"]}','')
  on conflict do nothing;

with inserted as (
  insert into public.submissions (job_id, candidate_id, note, status, due_at, public_profile)
    select c.job_id, c.id, seed.note, seed.status,
      case when seed.status = 'review' then now() + interval '24 hours' end,
      case when seed.status <> 'draft' then c.profile end
    from public.candidates c join (values
      ('eng-024','maya','draft','Owned two Spring Boot services and deployed them to AWS ECS. Confirmed four hours of U.S. Eastern overlap.'),
      ('eng-024','arjun','draft','Built Spring Boot APIs and Kafka consumers. Confirmed working-hours overlap. Production AWS deployment ownership is still open.'),
      ('eng-024','sofia','review','Migrated a Java service to AWS and tuned PostgreSQL queries. Confirmed working-hours overlap.'),
      ('eng-024','rohan','arranged','Maintains Spring Boot payment services and builds Docker images. Confirmed working hours.'),
      ('eng-024','priya','draft','Built Java REST APIs and optimized reporting queries. Will screen for Spring Boot and AWS.'),
      ('eng-031','nina','review','Maintained a production deployment pipeline and instrumented alerts.')
    ) as seed(job_id, id, status, note) on c.job_id = seed.job_id and c.id = seed.id
    on conflict do nothing returning job_id, candidate_id, status
)
insert into public.submission_events (job_id, candidate_id, actor, title, happened_at)
  select i.job_id, i.candidate_id, e.actor, e.title, now() - (e.days || ' days')::interval
  from inserted i join (values
    ('review', 'recruiter', 'Candidate submitted', 1),
    ('arranged', 'recruiter', 'Candidate submitted', 5),
    ('arranged', 'client', 'Client requested an interview', 4),
    ('arranged', 'recruiter', 'Recruiter arranged the interview', 3)
  ) as e(status, actor, title, days) on e.status = i.status
  order by e.days desc;

commit;
