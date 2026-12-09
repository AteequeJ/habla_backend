-- Level-adaptive teaching (docs/05-level-adaptive-teaching.md)

-- How the learner's level was set, and when.
alter table public.profiles
  add column level_source text check (level_source in ('self', 'placement', 'auto')),
  add column level_updated_at timestamptz;

grant update (level_source, level_updated_at) on public.profiles to authenticated;

-- The level a session was taught at (snapshot at start, so changing level mid-chat doesn't shift it).
alter table public.sessions
  add column cefr_level cefr_level;
