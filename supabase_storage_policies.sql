-- Storage bucket for AI interview recordings
-- This file contains the SQL commands to set up storage policies for interview recordings

-- Create the storage bucket (if not exists)
insert into storage.buckets (id, name, public)
values ('ai-interview-recordings', 'ai-interview-recordings', false)
on conflict (id) do nothing;

-- Policy: Allow authenticated users to upload recordings
-- This allows the interview system to upload recordings during the interview
create policy "Allow authenticated users to upload interview recordings"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'ai-interview-recordings'
);

-- Policy: Allow authenticated users to read their own organization's recordings
-- This allows hiring team members to view recordings for their projects
create policy "Allow authenticated users to read interview recordings"
on storage.objects for select
to authenticated
using (
  bucket_id = 'ai-interview-recordings'
);

-- Policy: Allow authenticated users to update recordings (for re-uploads if needed)
create policy "Allow authenticated users to update interview recordings"
on storage.objects for update
to authenticated
using (
  bucket_id = 'ai-interview-recordings'
);

-- Policy: Allow authenticated users to delete recordings (for cleanup/GDPR)
create policy "Allow authenticated users to delete interview recordings"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'ai-interview-recordings'
);

-- Note: For production, you may want to add more restrictive policies based on:
-- 1. User roles (only hiring managers can view)
-- 2. Project ownership (only team members of the project can view)
-- 3. Time-based access (recordings expire after X days)
-- 
-- Example of a more restrictive policy:
-- 
-- create policy "Hiring team can view project recordings"
-- on storage.objects for select
-- to authenticated
-- using (
--   bucket_id = 'ai-interview-recordings' AND
--   auth.uid() in (
--     select user_id from project_team_members 
--     where project_id = (
--       select hiring_project_id from ai_interview_sessions 
--       where id::text = split_part(name, '/', 1)
--     )
--   )
-- );
