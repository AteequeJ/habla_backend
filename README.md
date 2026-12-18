# Habla — backend

Habla is an AI conversation partner for learning Spanish. Learners text with a cast of Spanish-speaking
characters who live their own lives, remember them and start situations themselves. Replies are
pitched at the learner's CEFR level, mistakes are corrected under their messages, and any Spanish word
can be tapped for its English meaning.

This repo is the **Supabase backend**: Postgres schema + RLS (`migrations/`), seed content
(`seed.sql`) and the `converse` Edge Function (`functions/converse/`). The Flutter app lives in
[habla_app](https://github.com/AteequeJ/habla_app). Project docs are in [`docs/`](docs/README.md).

## Local setup

Expected layout (two repos side by side):

```
habla/
  app/        ← habla_app
  supabase/   ← this repo (habla_backend)
```

```bash
# 1. AI keys for the `converse` function (git-ignored)
cp supabase/functions/.env.example supabase/functions/.env   # set AI_PROVIDER + key

# 2. Start Docker Desktop, then the local stack (applies migrations + seed, serves functions)
npx supabase start
npx supabase status            # copy API URL + anon key

# 3. Configure and run the app
cd app
cp env.example.json env.json   # paste URL + key
flutter run --dart-define-from-file=env.json
```

Android emulator: use `http://10.0.2.2:54321` as `SUPABASE_URL`.
Reset the DB after changing migrations/seed: `npx supabase db reset` (wipes local data).
Problems? See [docs/02-setup-and-troubleshooting.md](docs/02-setup-and-troubleshooting.md).
