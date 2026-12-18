# Habla — Build Guide

Habla is an AI conversation partner for learning Spanish. Learners text with a cast of Spanish-speaking
characters who live their own lives, remember them and start situations themselves. The app adapts to their CEFR level, corrects mistakes without breaking
the scene, lets them tap any Spanish word for its English meaning, and turns their mistakes
into spaced-repetition flashcards.

| Doc | What it covers |
| --- | --- |
| [01-architecture.md](01-architecture.md) | Components, request flow, where each responsibility lives |
| [02-setup-and-troubleshooting.md](02-setup-and-troubleshooting.md) | Local setup, env config, fixes for 503 / "AI is not configured" |
| [03-data-model.md](03-data-model.md) | Tables, RLS rules, seed content, planned migrations |
| [04-converse-api.md](04-converse-api.md) | Edge Function contract: actions, payloads, errors |
| [05-level-adaptive-teaching.md](05-level-adaptive-teaching.md) | How the learner's level drives the tutor (spec) |
| [06-tap-to-translate.md](06-tap-to-translate.md) | Tap a Spanish word → English translation + meaning (spec) |
| [07-flutter-app.md](07-flutter-app.md) | App structure, screens, providers, conventions |
| [08-roadmap.md](08-roadmap.md) | Build order, milestone by milestone |
| [09-chats.md](09-chats.md) | Chats home: contacts, ongoing threads, characters texting first, memory |
| [10-flashcards.md](10-flashcards.md) | Repasar: word and mistake cards, FSRS review |

## Status (2026-12-09)

| Area | State |
| --- | --- |
| Auth, chats home (8 contacts, ongoing threads, characters text first, memory) | Built — doc 09 |
| Scenario list / scenario screen | Removed from the app (backend `start` action and `scenarios` table remain) |
| `converse` Edge Function (open_chat / nudge / reply / lookup, Gemini or Claude) | Built |
| Corrections + error memory (`error_events`, `error_profile`) | Built (server side); no UI to review errors yet |
| Whole-message translation | Built ("Translate sentence" button under each tutor message) |
| Level-adaptive teaching | Built: level picker on first sign-in + home chip, per-level tutor rules, weak-spot practice, chats follow the current level. Placement chat and auto level-up not built |
| Tap-a-word translation | Built: glosses with every reply, `lookup` fallback (cached on the message), word sheet, add to flashcards |
| Flashcards (FSRS) | Built: word and mistake cards, FSRS review screen (Repasar), due-count badge on Chats |
| Placement chat, free talk, voice, subscriptions | Not built |
