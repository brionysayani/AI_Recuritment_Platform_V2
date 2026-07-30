-- Baseline RLS policies for the authenticated hiring workspace.
-- Run this after the schema is created. These policies intentionally keep the
-- current single-workspace app behavior while making RLS explicit for deploys.

alter table public.candidates enable row level security;
alter table public.hiring_projects enable row level security;
alter table public.job_posts enable row level security;
alter table public.cv_evaluation_criteria enable row level security;
alter table public.cv_criteria_items enable row level security;
alter table public.project_criteria_mapping enable row level security;
alter table public.cv_evaluations enable row level security;
alter table public.ai_interview_sets enable row level security;
alter table public.ai_interview_questions enable row level security;
alter table public.ai_interview_invites enable row level security;
alter table public.ai_interview_sessions enable row level security;
alter table public.ai_interview_messages enable row level security;
alter table public.retell_call_logs enable row level security;

drop policy if exists "authenticated can manage candidates" on public.candidates;
create policy "authenticated can manage candidates"
on public.candidates
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage hiring projects" on public.hiring_projects;
create policy "authenticated can manage hiring projects"
on public.hiring_projects
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage job posts" on public.job_posts;
create policy "authenticated can manage job posts"
on public.job_posts
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage cv criteria" on public.cv_evaluation_criteria;
create policy "authenticated can manage cv criteria"
on public.cv_evaluation_criteria
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage cv criteria items" on public.cv_criteria_items;
create policy "authenticated can manage cv criteria items"
on public.cv_criteria_items
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage project criteria mappings" on public.project_criteria_mapping;
create policy "authenticated can manage project criteria mappings"
on public.project_criteria_mapping
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage cv evaluations" on public.cv_evaluations;
create policy "authenticated can manage cv evaluations"
on public.cv_evaluations
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage interview sets" on public.ai_interview_sets;
create policy "authenticated can manage interview sets"
on public.ai_interview_sets
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage interview questions" on public.ai_interview_questions;
create policy "authenticated can manage interview questions"
on public.ai_interview_questions
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage interview invites" on public.ai_interview_invites;
create policy "authenticated can manage interview invites"
on public.ai_interview_invites
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage interview sessions" on public.ai_interview_sessions;
create policy "authenticated can manage interview sessions"
on public.ai_interview_sessions
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage interview messages" on public.ai_interview_messages;
create policy "authenticated can manage interview messages"
on public.ai_interview_messages
for all
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can manage retell call logs" on public.retell_call_logs;
create policy "authenticated can manage retell call logs"
on public.retell_call_logs
for all
to authenticated
using (true)
with check (true);
