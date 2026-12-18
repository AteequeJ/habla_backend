# `converse` Edge Function API

`POST /functions/v1/converse` with `Authorization: Bearer <user access token>` (the Flutter
client's `functions.invoke` adds it). All responses are JSON. Errors are `{ "error": "<message for the user>" }`.

## Actions

### `start` — begin a scenario

```json
{ "action": "start", "scenario_id": "cafe-order" }
```
→ `200 { "session_id": "<uuid>", "messages": [ { "id", "role": "assistant", "text", "meta", "created_at" } ] }`

Creates a session, inserts the character's `opening_line`, upserts `can_do_progress`. No AI call.

### `reply` — one learner turn

```json
{ "action": "reply", "session_id": "<uuid>", "text": "Quiero un café con leche" }
```
→ `200`
```json
{
  "messages": [ { "role": "user", "meta": { "corrections": [] }, ... },
                { "role": "assistant", "meta": { "translation": "..." }, ... } ],
  "corrections": [ ... ],
  "goal_achieved": false
}
```

### `open_chat` — open a chat thread (doc 09)

```json
{ "action": "open_chat", "character_id": "lucia" }
```
→ `200 { "session_id": "<uuid>", "messages": [ ... ] }`. Creates the thread on first open (the character
sends a first message), marks it read. `404 Contact not found` for unknown ids.

### `nudge` — a character texts first (doc 09)

```json
{ "action": "nudge" }
```
→ `200 { "nudged": "mateo" }` or `{ "nudged": null }`. Called once on app open.

`reply` works for chats too. Its response has the same shape; `goal_achieved` is always false, and
assistant glosses arrive a moment later in `messages.meta.glosses`.

### `lookup` — one word's meaning (doc 06)

```json
{ "action": "lookup", "message_id": "<uuid>", "word": "pongo" }
```
→ `200 { "gloss": { "form": "pongo", "lemma": "poner", "pos": "verb", "translation": "I get (you)",
        "meaning": "1st person present of 'poner'; in a bar '¿qué te pongo?' = 'what can I get you?'" } }`

The message must belong to the caller and contain the word (400 otherwise). The result is appended to
the message's `meta.glosses`, so each word is looked up at most once. For the learner's own messages
the meaning also points out a misspelled or wrong word.

## Errors

| Status | Message (shown in app) | When |
| --- | --- | --- |
| 400 | Unknown action / Message is empty / Message is too long | Bad input (max 1000 chars) |
| 401 | Missing access token / Not signed in | No or invalid JWT |
| 404 | Scenario not found / Session not found | Wrong id or not the owner |
| 409 | This conversation has ended | Session already closed |
| 422 | The tutor couldn't respond to that. Try rephrasing. | Model refusal / safety block |
| 429 | You've reached today's free conversation limit… | `usage.chat_turns >= FREE_DAILY_TURNS` on free plan |
| 503 | AI is not configured / misconfigured / The tutor is busy | Missing or bad key, unknown provider, provider rate-limited |
| 503 (from gateway, no JSON `error`) | Could not reach the tutor (503) | Edge runtime not running — see doc 02 |
| 500 | Something went wrong. Please try again. | Anything unexpected; see `docker logs supabase_edge_runtime_habla` |

## AI output contract (`turnSchema`)

```ts
{ reply: string,            // Spanish, in character
  translation: string,      // English of reply
  corrections: { original, corrected, explanation, category }[],   // learner's last message only
  goal_achieved: boolean,
  glosses: { form, lemma, pos, translation, meaning }[] }   // every distinct word of reply
```

Any field you add must be added to `turnSchema`, the `Turn` type and `normalizeTurn` (which
validates output from both providers). Corrections are capped per level after the model answers.
