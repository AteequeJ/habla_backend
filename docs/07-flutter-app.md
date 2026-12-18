# Flutter app

Stack: Flutter, `flutter_riverpod` 3, `go_router` 18, `supabase_flutter` 2. Config comes from
`--dart-define-from-file=env.json` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`), read in `lib/core/env.dart`.

## Layout (feature-first)

```
lib/
  main.dart                     Supabase.initialize + ProviderScope
  core/  env.dart · supabase.dart (supabaseProvider) · router.dart · theme.dart
  features/<feature>/
    data/          repositories: the only place that calls Supabase
    domain/        plain models with fromJson
    presentation/  screens + widgets
```

| Feature | Exists | Planned |
| --- | --- | --- |
| `auth` | `SignInScreen` | — |
| `home` | Scenario list | Level chip, grouped list (doc 05), review entry |
| `scenarios` | `ScenarioRepository`, `Scenario` | Level grouping |
| `conversation` | `ConversationScreen`, repository, `ChatMessage`/`Correction` | Tappable words + word sheet (doc 06) |
| `onboarding` | — | Level picker, placement chat (doc 05) |
| `flashcards` | — | Review screen with FSRS (`fsrs` Dart package), due count on home |
| `progress` | — | Error profile ("your weak spots"), can-do list |

## Routes (`core/router.dart`)

| Path | Screen | Guard |
| --- | --- | --- |
| `/sign-in` | SignInScreen | Signed-out only |
| `/` | HomeScreen | Signed-in |
| `/conversation` | ConversationScreen (`extra: Scenario`) | Redirects home without a scenario |
| `/onboarding/level` (planned) | Level picker | Redirect here while `profiles.cefr_level` is null |
| `/flashcards` (planned) | Review | — |

For the onboarding redirect, expose a `profileProvider` (a `FutureProvider` that reads `profiles`).
Have the router `ref.listen` to it, so the redirect re-runs when the level is saved.

## Conventions

- Screens never call `Supabase.instance` directly. They go through a repository provider.
- Errors from `converse` reach the UI as `ConversationException(message)`, and the message is shown as is.
  The server writes those messages for the user.
- Optimistic UI for sending, rolled back on error (see `_send`).
- `TapGestureRecognizer`s must be disposed, so word-tappable text has to be a `StatefulWidget`.

## Run

```bash
cd app
flutter run --dart-define-from-file=env.json
flutter analyze && flutter test
```
