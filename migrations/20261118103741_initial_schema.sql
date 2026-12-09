-- Habla: initial schema
-- Users only ever see their own rows (RLS). Content tables (characters, scenarios) are read-only to clients.

create type cefr_level as enum ('A1', 'A2', 'B1', 'B2', 'C1', 'C2');
create type plan_tier as enum ('free', 'pro');
create type message_role as enum ('user', 'assistant');

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  display_name     text,
  native_language  text not null default 'en',
  target_language  text not null default 'es',
  cefr_level       cefr_level,                 -- null until placement chat is done
  dialect_pref     text not null default 'any' check (dialect_pref in ('any', 'es-ES', 'es-MX')),
  plan             plan_tier not null default 'free',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Auto-create a profile when a user signs up.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Content: characters & scenarios (seeded, read-only for clients)
-- ---------------------------------------------------------------------------
create table public.characters (
  id              text primary key,             -- e.g. 'lucia'
  name            text not null,
  region          text not null check (region in ('es-ES', 'es-MX')),
  persona         text not null,
  speaking_style  text not null,
  tts_voice_id    text,
  avatar_url      text
);

create table public.scenarios (
  id                text primary key,           -- e.g. 'taqueria-order'
  title             text not null,
  title_es          text not null,
  emoji             text not null default '💬',
  setting           text not null,
  goal              text not null,              -- what the learner must accomplish
  success_criteria  text not null,              -- how the AI judges goal completion
  cefr_min          cefr_level not null,
  cefr_max          cefr_level not null,
  character_id      text not null references public.characters (id),
  opening_line      text not null,
  sort_order        int not null default 0,
  is_active         boolean not null default true
);

-- ---------------------------------------------------------------------------
-- Conversations
-- ---------------------------------------------------------------------------
create table public.sessions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  scenario_id    text references public.scenarios (id),   -- null = placement / free talk
  kind           text not null default 'scenario' check (kind in ('scenario', 'placement', 'free_talk')),
  started_at     timestamptz not null default now(),
  ended_at       timestamptz,
  goal_achieved  boolean,
  summary_json   jsonb
);
create index on public.sessions (user_id, started_at desc);

create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.sessions (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        message_role not null,
  text        text not null,
  audio_path  text,
  meta        jsonb,                      -- e.g. detected errors for this turn, hint usage
  created_at  timestamptz not null default now()
);
create index on public.messages (session_id, created_at);

-- ---------------------------------------------------------------------------
-- Error memory
-- ---------------------------------------------------------------------------
create table public.error_events (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  session_id   uuid references public.sessions (id) on delete set null,
  category     text not null,             -- ser_estar, gender_agreement, subjunctive, ...
  original     text not null,
  corrected    text not null,
  explanation  text,
  created_at   timestamptz not null default now()
);
create index on public.error_events (user_id, category);

create table public.error_profile (
  user_id        uuid not null references auth.users (id) on delete cascade,
  category       text not null,
  count          int not null default 0,
  last_seen      timestamptz not null default now(),
  mastery_score  real not null default 0 check (mastery_score between 0 and 1),
  primary key (user_id, category)
);

-- ---------------------------------------------------------------------------
-- Flashcards (FSRS scheduling fields)
-- ---------------------------------------------------------------------------
create table public.flashcards (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  front              text not null,
  back               text not null,
  context_sentence   text,
  source_session_id  uuid references public.sessions (id) on delete set null,
  error_category     text,
  due                timestamptz not null default now(),
  stability          real not null default 0,
  difficulty         real not null default 0,
  elapsed_days       int not null default 0,
  scheduled_days     int not null default 0,
  reps               int not null default 0,
  lapses             int not null default 0,
  state              smallint not null default 0,   -- 0 new, 1 learning, 2 review, 3 relearning
  last_review        timestamptz,
  created_at         timestamptz not null default now(),
  unique (user_id, front)
);
create index on public.flashcards (user_id, due);

-- ---------------------------------------------------------------------------
-- Progress & usage
-- ---------------------------------------------------------------------------
create table public.can_do_progress (
  user_id          uuid not null references auth.users (id) on delete cascade,
  scenario_id      text not null references public.scenarios (id),
  best_result      text not null default 'attempted' check (best_result in ('attempted', 'partial', 'achieved')),
  completed_count  int not null default 0,
  last_played      timestamptz not null default now(),
  primary key (user_id, scenario_id)
);

create table public.usage (
  user_id        uuid not null references auth.users (id) on delete cascade,
  day            date not null default current_date,
  chat_turns     int not null default 0,
  audio_seconds  int not null default 0,
  primary key (user_id, day)
);

-- Atomic usage increment used by edge functions (service role).
create function public.increment_usage(p_user uuid, p_turns int default 0, p_audio int default 0)
returns public.usage
language sql
security definer set search_path = ''
as $$
  insert into public.usage (user_id, day, chat_turns, audio_seconds)
  values (p_user, current_date, p_turns, p_audio)
  on conflict (user_id, day) do update
    set chat_turns = public.usage.chat_turns + excluded.chat_turns,
        audio_seconds = public.usage.audio_seconds + excluded.audio_seconds
  returning *;
$$;
revoke execute on function public.increment_usage from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.characters      enable row level security;
alter table public.scenarios       enable row level security;
alter table public.sessions        enable row level security;
alter table public.messages        enable row level security;
alter table public.error_events    enable row level security;
alter table public.error_profile   enable row level security;
alter table public.flashcards      enable row level security;
alter table public.can_do_progress enable row level security;
alter table public.usage           enable row level security;

-- Content: any signed-in user can read.
create policy "read characters" on public.characters for select to authenticated using (true);
create policy "read scenarios"  on public.scenarios  for select to authenticated using (is_active);

-- Profiles: read/update own (plan is changed only by the server).
create policy "own profile read"   on public.profiles for select to authenticated using (user_id = auth.uid());
create policy "own profile update" on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Only these columns are client-editable; `plan` is set server-side (subscription webhook).
revoke update on public.profiles from authenticated, anon;
grant update (display_name, native_language, cefr_level, dialect_pref, updated_at)
  on public.profiles to authenticated;

-- Sessions/messages/errors/progress are written by edge functions (service role); clients read own rows.
create policy "own sessions read"     on public.sessions        for select to authenticated using (user_id = auth.uid());
create policy "own messages read"     on public.messages        for select to authenticated using (user_id = auth.uid());
create policy "own errors read"       on public.error_events    for select to authenticated using (user_id = auth.uid());
create policy "own error profile"     on public.error_profile   for select to authenticated using (user_id = auth.uid());
create policy "own progress read"     on public.can_do_progress for select to authenticated using (user_id = auth.uid());
create policy "own usage read"        on public.usage           for select to authenticated using (user_id = auth.uid());

-- Flashcards: clients schedule reviews locally (FSRS) and write back; full CRUD on own cards.
create policy "own flashcards" on public.flashcards for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
