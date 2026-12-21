create table if not exists public.bot_state (
  key text primary key,
  value jsonb not null
);
-- RLS on, koi policy nahi: sirf secret key wala server padh/likh sakta hai
alter table public.bot_state enable row level security;
