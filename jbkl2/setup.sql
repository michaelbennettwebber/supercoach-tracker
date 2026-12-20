-- JB Keeper League 2 draft tracker: shared league data.
-- Run once in Supabase > SQL Editor. Anyone can read; only the listed login can save.
create table if not exists public.league_data (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz default now()
);
alter table public.league_data enable row level security;
create policy "anyone can read league data" on public.league_data
  for select using (true);
create policy "commissioner can save league data" on public.league_data
  for all to authenticated
  using ((auth.jwt() ->> 'email') = 'mwebber@drsctracker.com')
  with check ((auth.jwt() ->> 'email') = 'mwebber@drsctracker.com');
grant select on public.league_data to anon;
grant select, insert, update on public.league_data to authenticated;
