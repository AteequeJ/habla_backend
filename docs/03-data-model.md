# Data model

Source: `supabase/migrations/20261118103741_initial_schema.sql`. Seed content: `supabase/seed.sql`.

## Tables

| Table | Key | Purpose | Client access (RLS) |
| --- | --- | --- | --- |
| `profiles` | `user_id` | Name, native/target language, **`cefr_level`**, dialect, plan | Read own; update only `display_name, native_language, cefr_level, dialect_pref, updated_at` |
| `characters` | `id` text | AI personas: persona, speaking style, region `es-ES`/`es-MX` | Read (signed in) |
| `scenarios` | `id` text | Role-play: setting, goal, success criteria, `cefr_min..cefr_max`, character, opening line | Read active |
| `sessions` | uuid | One conversation; `kind` scenario/placement/free_talk; `ended_at`, `goal_achieved` | Read own |
| `messages` | uuid | Turns; `meta` jsonb holds `translation` (assistant) or `corrections` (user) | Read own |
| `error_events` | uuid | Every correction, with category | Read own |
| `error_profile` | `(user_id, category)` | Running count + `mastery_score` per error category | Read own |
| `flashcards` | uuid | FSRS card state; unique `(user_id, front)` | Full CRUD on own |
| `can_do_progress` | `(user_id, scenario_id)` | attempted / partial / achieved, completion count | Read own |
| `usage` | `(user_id, day)` | Daily chat turns / audio seconds; `increment_usage()` RPC (service role only) | Read own |

A trigger (`on_auth_user_created`) creates a `profiles` row on sign-up. `cefr_level` starts **null**.

## `messages.meta` shape

```jsonc
// assistant message
{ "translation": "Good morning! What can I get you?",
  "glosses": [ { "form": "tenemos", "lemma": "tener", "pos": "verb",
                 "translation": "we have", "meaning": "Present tense, nosotros, of tener." } ] }
// user message
{ "corrections": [ { "original": "yo es", "corrected": "yo soy",
                     "explanation": "Use 'soy' with yo.", "category": "verb_conjugation" } ],
  "glosses": [ /* only words the learner looked up */ ] }
```

Error categories (fixed enum in `converse`): `ser_estar, gender_agreement, number_agreement,
verb_conjugation, preterite_imperfect, subjunctive, por_para, prepositions, articles, pronouns,
word_order, vocabulary, spelling_accents, register, other`.

## Seed content

4 characters (Lucía es-ES, Don Ramón es-MX, Sofía es-MX, Javier es-ES) and starter scenarios at
A1–B1. To add a scenario, append to `seed.sql` and run `npx supabase db reset` (this wipes local data).

## Later migrations

| Migration | For | Change |
| --- | --- | --- |
| `20261209120000_level_fields` | Doc 05 | `profiles.level_source` (`self` / `placement` / `auto`), `profiles.level_updated_at` (both client-editable); `sessions.cefr_level` = level the session was taught at |
| `20261209130000_flashcard_source` | Doc 06 | `flashcards.source` (`error` / `word`, default `error`) |

Word lookups are cached in the message's own `meta.glosses`, so no separate cache table.
