# Architecture

Habla has three parts: a Flutter app, a Supabase backend, and an AI provider. The app's only access
to the AI is through the `converse` Edge Function. All writes to conversation data go through that
function too.

```
┌──────────────────────────┐        ┌────────────────────────────── Supabase ─────────────────────────────┐
│ Flutter app (iOS/Android)│        │                                                                      │
│  Riverpod · go_router    │  JWT   │  Kong gateway :54321                                                 │
│                          ├───────►│   ├─ /auth/v1      → GoTrue (email sign-in)                          │
│  reads own rows ─────────┼───────►│   ├─ /rest/v1      → PostgREST → Postgres (RLS: read own rows)       │
│  invoke('converse') ─────┼───────►│   └─ /functions/v1 → Edge Runtime → converse/index.ts                │
└──────────────────────────┘        │                                    │  service role: all writes      │
                                    │                                    ▼                                 │
                                    │                               Postgres                               │
                                    └────────────────────────────────────┼─────────────────────────────────┘
                                                                         │ HTTPS, JSON-schema output
                                                                         ▼
                                                        Gemini (default) or Anthropic Claude
```

## Responsibilities

| Component | Owns | Never does |
| --- | --- | --- |
| Flutter app | UI, auth session, reading own data, flashcard review scheduling (FSRS, client-side) | Talk to the AI directly, write sessions/messages |
| `converse` Edge Function | Sessions, messages, the AI call, corrections, error memory, usage limits, goal completion | Trust client-supplied user ids (uses the JWT) |
| Postgres + RLS | Source of truth; clients read only their own rows | — |
| AI provider | One in-character reply + translation + corrections per turn, as strict JSON | — |

## One conversation turn

1. App calls `converse` with `{action: "reply", session_id, text}` and the user's JWT.
2. Function checks the user, the session owner, and the daily free-turn limit.
3. It loads the scenario, character, learner level and up to 60 prior messages.
4. It builds the system prompt and calls the AI with a JSON schema (`reply`, `translation`,
   `corrections[]`, `goal_achieved`).
5. Only after the AI answers does it insert both messages, so a failed call leaves no orphan.
6. It records errors, increments usage, and closes the session if the goal is met.
7. App replaces its optimistic bubble with the saved pair.

## Key decisions

- **Server owns writes.** Clients can't forge corrections, skip usage limits, or mark goals achieved.
- **Provider switch via env.** `AI_PROVIDER=gemini|anthropic`; both return the same `Turn` shape.
- **Structured output, not free text.** The schema is the contract between prompt and UI; adding a
  feature (e.g. word glosses, doc 06) means adding a field to `turnSchema`.
