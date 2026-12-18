# Chats

The app's home is a messaging app. Each AI character is a contact with one ongoing thread.
Characters remember you, live their own lives, and start situations themselves: invitations,
problems, news, plans. Nothing about a situation is preloaded. Level adaptation, corrections and
tap-to-translate (docs 05, 06) all work inside chats.

## Contacts

The cast lives in `characters` (rows with `is_contact = true`, seeded in `seed.sql`):

| Contact | Region | Who they are to the learner |
| --- | --- | --- |
| 💃 Lucía | es-ES, Madrid | Friend from a language exchange; café shifts, theatre, cat Churro |
| 🌮 Don Ramón | es-MX, Oaxaca | Runs the taquería where you stayed; new to texting |
| 🎧 Valeria | es-MX, Guadalajara | Language-exchange partner; student, slang, memes |
| 🧗 Mateo | es-ES, Valencia | Friend from a trip; always organising plans |
| 💻 Diego | es-MX, CDMX | Remote coworker; football, his puppy Taquito |
| 🏢 Sofía | es-MX, CDMX | Agent for your rented apartment; formal usted |
| 🛎️ Javier | es-ES, Barcelona | Hotel concierge turned ironic friend |
| 🌻 Carmen | es-ES, Madrid | Neighbour downstairs; gossip and recipes |

Each has `backstory` (material for situations), `texting_style`, `relationship` and `timezone`. The
prompt gives them their local date and time. To add a contact, add a row to the upsert at the end of
`seed.sql` and re-run that block, or `npx supabase db reset`.

## How a chat works

| Moment | What happens (`converse` action) |
| --- | --- |
| App opens | `nudge`: at most one character texts first, starting a new situation. Rules: no character has texted first in the last 3 h; the chosen one has had no messages for 20 h (or never talked); never double-texts an unanswered opener. Their thread gets an unread badge. |
| Learner opens a chat | `open_chat`: creates the thread on first open (the character says hi and starts something), marks it read, returns messages not yet folded into memory. |
| Learner sends | `reply`: in-character reply + translation + corrections + updated `storyline`, about 1–3 s. Word glosses are generated **after** the response, in the background, and saved on the message. |
| Learner taps a word | App uses glosses it has; otherwise re-reads the message's saved glosses; otherwise `lookup` for that one word. |
| Chat gets long | After a reply, if 50+ messages aren't summarised, older ones are folded into `sessions.memory` (≤150 words of notes: the learner's name, life, plans, open threads), keeping the last 20 verbatim. |

Thread state lives on the `sessions` row (`kind = 'chat'`, one per user + character): `storyline`,
`memory`, `memory_upto`, `last_message_*` (list preview), `unread_count`, `last_nudged_at`.

## Level

Chats use the learner's **current** profile level (not a per-session snapshot), the same
`LEVEL_RULES` as doc 05. Below B1, characters drop texting slang and abbreviations but keep their personality.

## App

| File | Role |
| --- | --- |
| `features/chats/presentation/chats_screen.dart` | Home: contacts, most recent first, preview, time, unread badge; triggers `nudge` once per launch |
| `features/chats/presentation/chat_screen.dart` | One thread: bubbles with times, day separators, tap-a-word, translate, corrections |
| `features/chats/data/contacts_repository.dart` | Contacts with the user's thread embedded (`characters` + `sessions`, RLS) |
| `features/conversation/data/conversation_repository.dart` | `openChat`, `reply`, `nudge`, `lookup`, `savedGlosses`, `addWordCard` |

The old scenario list and screen were removed from the app. They are in git history (`habla` repo,
commit `27ce918`). The `scenarios` table and `start` action are still in the backend.

## Limits and costs

- Each learner message = 2 AI calls (reply + glosses). Each nudge or first open = 2. Memory folds add 1 every ~30 messages.
- **The Gemini free tier is per model and small.** `gemini-3.5-flash` allows only 20 requests/day, which
  is why the default is `gemini-3.1-flash-lite`: much higher free quota and ~1 s replies. For
  production, enable billing or switch to `AI_PROVIDER=anthropic`.
- Not built yet: push notifications (characters only text first when the app opens), voice notes,
  images/stickers, group chats.
