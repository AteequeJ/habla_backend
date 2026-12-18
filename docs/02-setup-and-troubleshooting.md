# Local setup and troubleshooting

## Prerequisites

- Docker Desktop running, with **at least 20 GB free on the Mac's disk** (Supabase images ≈ 8 GB,
  plus the Docker VM disk grows over time).
- Flutter SDK, Xcode and/or Android SDK.
- Node (for `npx supabase`).

## First run

```bash
# 1. AI keys for the `converse` function (git-ignored)
cp supabase/functions/.env.example supabase/functions/.env
#    set AI_PROVIDER=gemini + GEMINI_API_KEY  (or AI_PROVIDER=anthropic + ANTHROPIC_API_KEY)

# 2. Start the local stack (applies migrations + seed, serves functions with functions/.env)
cd supabase && npx supabase start
npx supabase status        # API URL + anon key

# 3. App config
cd ../app && cp env.example.json env.json     # paste SUPABASE_URL + SUPABASE_ANON_KEY
flutter run --dart-define-from-file=env.json
```

Android emulator: `SUPABASE_URL` must be `http://10.0.2.2:54321`.

## Environment variables (`supabase/functions/.env`)

| Var | Required | Default | Notes |
| --- | --- | --- | --- |
| `AI_PROVIDER` | yes | `gemini` | `gemini` or `anthropic` |
| `GEMINI_API_KEY` | if gemini | — | aistudio.google.com/apikey |
| `GEMINI_MODEL` | no | `gemini-3.1-flash-lite` | Google retires old models for new keys (a 404 "no longer available" in the logs means pick a newer one). Free-tier quota is per model: `gemini-3.5-flash` allows only 20 requests/day, flash-lite far more |
| `GEMINI_THINKING` | no | `minimal` | Gemini thinking level |
| `ANTHROPIC_API_KEY` | if anthropic | — | console.anthropic.com |
| `ANTHROPIC_MODEL` | no | `claude-opus-5-5` | |
| `FREE_DAILY_TURNS` | no | `50` | per user per day on the free plan |

**`.env` is read only when the edge-runtime container is created.** After editing it, run
`npx supabase stop && npx supabase start`. Restarting the container is not enough. You can also run
`npx supabase functions serve --env-file supabase/functions/.env` in a separate terminal while you work on functions.

Check what the running function actually sees:

```bash
docker exec supabase_edge_runtime_habla env | grep -E 'AI_PROVIDER|_API_KEY' | sed -E 's/=(.{4}).*/=\1…/'
```

## Troubleshooting

| Symptom in the app | Cause | Fix |
| --- | --- | --- |
| `Could not reach the tutor (503)` when opening a chat | Edge runtime container not running (`docker ps` has no `supabase_edge_runtime_habla`) | `npx supabase stop && npx supabase start` |
| "AI is not configured on the server (missing …_API_KEY)" | Container was created before the key was put in `functions/.env` | Stop + start the stack (see above), then check with `docker exec … env` |
| "AI is misconfigured … unknown AI_PROVIDER" | Typo in `AI_PROVIDER` | Use `gemini` or `anthropic` |
| "AI is misconfigured … invalid … key" | Key rejected by the provider | Generate a new key |
| "The tutor is busy right now" | Provider rate limit (429) or overload | Wait; on Gemini free tier, limits are per minute |
| `Docker Desktop is unable to start`, `read-only file system`, `input/output error` during `supabase start` | **Mac disk full** — the Docker VM can't write | Free space (below), quit and reopen Docker Desktop, then `npx supabase start` |
| `supabase_db_habla container is not ready … ECONNREFUSED 127.0.0.1:54322`; `docker logs supabase_db_habla` shows a restart loop, exit code 139 | The CLI moved to a newer Postgres image and that image is broken (e.g. pulled while the disk was full) | Pin the version the DB was created with: `echo 17.12.0.002 > supabase/.temp/postgres-version`, then `npx supabase stop && npx supabase start` |
| Replies take 15–40 s, then "The tutor is busy right now" | Gemini free-tier quota for that model is used up (logs: `429 … Quota exceeded … limit: 20`) | Wait for the daily reset, switch `GEMINI_MODEL` to a model with quota left, or enable billing |
| 503 after Docker Desktop restarts | The edge runtime container doesn't come back with the others | `docker start supabase_edge_runtime_habla` |
| Function edits don't take effect | The edge runtime cached the old code | `docker restart supabase_edge_runtime_habla` (keeps env) |
| 401 "Not signed in" | Expired session or wrong anon key in `env.json` | Sign out/in; re-copy the key from `supabase status` |

Logs: `docker logs -f supabase_edge_runtime_habla`. The function writes unexpected errors
there with `console.error`.

## Freeing disk space for Docker

These are caches and rebuild on demand:

```bash
flutter clean                                   # in app/ — build output
rm -rf ~/.gradle/caches                         # Gradle cache (re-downloads)
npm cache clean --force
xcrun simctl delete unavailable                 # old iOS simulators
docker system prune                             # stopped containers, dangling images (after Docker is up)
```

Unused Android emulator images live in `~/.android/avd` and are often several GB each. Delete the ones
you don't use from Android Studio's Device Manager.
