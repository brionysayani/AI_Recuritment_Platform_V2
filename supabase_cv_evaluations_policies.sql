-- Required for the UI to show candidates inside a hiring project.
-- database.txt maps project candidates through:
-- hiring_projects.id -> cv_evaluations.hiring_project_id -> cv_evaluations.candidate_id -> candidates.id
--
-- Run this in the Supabase SQL editor for the dev project if the UI shows
-- projects and candidates but returns 0 rows from cv_evaluations.

alter table public.cv_evaluations enable row level security;

drop policy if exists "authenticated can read cv evaluations" on public.cv_evaluations;
create policy "authenticated can read cv evaluations"
on public.cv_evaluations
for select
to authenticated
using (true);

drop policy if exists "authenticated can insert cv evaluations" on public.cv_evaluations;
create policy "authenticated can insert cv evaluations"
on public.cv_evaluations
for insert
to authenticated
with check (true);

drop policy if exists "authenticated can update cv evaluations" on public.cv_evaluations;
create policy "authenticated can update cv evaluations"
on public.cv_evaluations
for update
to authenticated
using (true)
with check (true);
