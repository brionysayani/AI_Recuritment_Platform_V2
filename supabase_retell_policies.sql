-- Required for the authenticated AI call logs workspace to show Retell call records.
-- Run this in the Supabase SQL editor if /ai-calling shows no records while
-- retell_call_logs contains data.

alter table public.retell_call_logs enable row level security;

drop policy if exists "authenticated can manage retell call logs" on public.retell_call_logs;
create policy "authenticated can manage retell call logs"
on public.retell_call_logs
for all
to authenticated
using (true)
with check (true);
