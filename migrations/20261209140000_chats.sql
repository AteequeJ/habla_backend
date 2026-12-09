-- WhatsApp-style chats (docs/09-chats.md): one ongoing thread per (user, character).
-- Situations are invented by the character as the chat goes; nothing is preloaded per chat.

-- Characters as chat contacts.
alter table public.characters
  add column relationship   text,                                   -- who they are to the learner
  add column backstory      text,                                   -- their life: material for situations
  add column texting_style  text,                                   -- how they write messages
  add column timezone       text not null default 'Europe/Madrid',  -- their local time, for realism
  add column avatar_emoji   text not null default '🙂',
  add column is_contact     boolean not null default false,
  add column contact_order  int not null default 0;

-- Chat threads are sessions of kind 'chat'.
alter table public.sessions drop constraint sessions_kind_check;
alter table public.sessions add constraint sessions_kind_check
  check (kind in ('scenario', 'placement', 'free_talk', 'chat'));

alter table public.sessions
  add column character_id          text references public.characters (id),
  add column storyline             text,          -- the situation currently in play (English, 1 sentence)
  add column memory                text,          -- rolling summary of older messages
  add column memory_upto           timestamptz,   -- messages up to here are folded into `memory`
  add column last_message_at       timestamptz,
  add column last_message_preview  text,
  add column last_message_role     message_role,
  add column unread_count          int not null default 0,
  add column last_nudged_at        timestamptz;   -- last time the character texted first

create unique index sessions_one_chat_per_character
  on public.sessions (user_id, character_id) where kind = 'chat';
