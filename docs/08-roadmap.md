# Roadmap

Each milestone can ship and be tested on its own. They are in dependency order.

| # | Milestone | Depends on | Done when |
| --- | --- | --- | --- |
| M0 ✅ | Stable local env | — | `supabase start` clean, chat works end to end with Gemini (doc 02) |
| M1 ✅ | Level onboarding (self-pick) | M0 | New user picks a level; `profiles.cefr_level` set; home shows the level chip |
| M2 ✅ | Level-aware prompt | M1 | `LEVEL_RULES` + weak spots in prompt; an A1 chat and a B2 chat of the same scenario read clearly different |
| M3 ✅ | Tap-a-word | M0 | Every assistant word tappable; sheet shows translation + meaning; add to flashcards works |
| M4 ✅ | Lookup fallback + cache | M3 | Learner's own words and old messages tappable; repeated lookups served from the message's `meta.glosses` |
| C1 ✅ | Chats home | M2, M3 | 8 contacts, ongoing threads, characters text first on app open, memory (doc 09) |
| M5 ✅ | Flashcards review | M3 | Due cards from errors and tapped words; FSRS scheduling; due count on home |
| M6 | Placement chat | M2 | "Not sure" path places a learner in ≤ 8 turns |
| M7 | Auto progression | M2 | Level-up suggested after 3 achieved scenarios and < 25% correction rate |
| M8 | Progress screen | M2 | Weak spots from `error_profile`, can-do checklist |
| M9 | Voice (STT/TTS) | M3 | Speak replies; character voice notes via `characters.tts_voice_id` |
| C2 | Push notifications | C1 | Characters text first while the app is closed (scheduled job + FCM/APNs) |
| M10 | Pro plan | — | Subscription webhook sets `profiles.plan = 'pro'`; no daily cap |

## Suggested next step

M0–M4 and C1 (chats) are done (2026-12-09); M5 (flashcard review) on 2026-12-10. Next: C2 (push
notifications), then M6/M7 to make the level self-adjusting.

## Testing checklist per milestone

- `converse`: call it with curl, using a real user JWT (sign in through the app, or with
  `supabase auth` in Studio at http://127.0.0.1:54323), and check status codes for every row of the error table (doc 04).
- App: `flutter analyze`, widget tests for the tokeniser (accents, `¿¡`, apostrophes, `ñ`), and one manual run on iOS and on Android.
