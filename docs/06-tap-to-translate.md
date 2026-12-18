# Tap-to-translate (word level)

**Goal:** tapping any Spanish word in a chat bubble opens a sheet with its English translation, its
meaning *in this sentence*, the base form, and an "Add to flashcards" button.

**Status: built (2026-12-09).** Differences from the plan below: no phrase-level glosses yet (one
entry per word; idioms are explained in each word's `meaning`); lookups are cached in the message's
`meta.glosses` instead of a `word_glosses` table, and are keyed by `message_id` so the server
only looks up words that are really in the user's own messages. Whole-sentence translation is a
"Translate sentence" button under each tutor message.

Latency: a reply with glosses takes ~5 s at A2 on `gemini-3.5-flash` (~2 s without). Lookups take
5–15 s the first time, instant after.

## Approach: glosses in the same AI call, lookup as fallback

| Option | Latency on tap | Cost | Context-aware | Verdict |
| --- | --- | --- | --- | --- |
| A. Model returns a gloss per word with each reply | 0 ms (already in `meta`) | +~150 output tokens/turn | Yes | **Use for assistant messages** |
| B. `lookup` action calls the AI on tap | 1–3 s | One small call per tap | Yes | **Fallback**: learner's own messages, old messages |
| C. Static dictionary on device | 0 ms | Free | No ("pongo" ≠ "what can I get you") | Skip for v1 |

### A. Extend the turn schema

Add to `turnSchema` in `converse/index.ts`:

```ts
glosses: {
  type: "array",
  description: "One entry per distinct word in `reply` (skip punctuation and proper names).",
  items: {
    type: "object",
    properties: {
      form:        { type: "string", description: "The word exactly as it appears in reply, lowercase." },
      lemma:       { type: "string", description: "Dictionary form, e.g. 'poner' for 'pongo'." },
      pos:         { type: "string", enum: ["noun","verb","adjective","adverb","pronoun","preposition","conjunction","article","interjection","phrase","other"] },
      translation: { type: "string", description: "English, as used here (1–4 words)." },
      meaning:     { type: "string", description: "One short English sentence: what it means here; for verbs, the tense/person." },
    },
    required: ["form","lemma","pos","translation","meaning"],
    additionalProperties: false,
  },
},
```

Add `"glosses"` to `required`. Store it on the assistant message: `meta: { translation, glosses }`.
In `askGemini`, validate it the same way as `corrections`: drop malformed entries, and default to `[]`.

Multi-word expressions (`¿qué te pongo?`, `a lo mejor`) can be one gloss with `pos: "phrase"`.
The UI then matches the longest phrase first.

### B. `lookup` action (fallback)

`{ action: "lookup", message_id, word }` → a small AI call with a gloss-only schema. Cache the result in
`word_glosses` keyed by `(form, lemma)`, and check the cache first. Rate-limit it: count it as 0.2 of a
turn in `usage`, or give it a separate daily cap of 200.

## Flutter UI

1. **Tokenise** the message text into word and non-word runs:
   `RegExp(r"[\p{L}\p{M}]+(?:['’][\p{L}]+)?", unicode: true)`.
2. Render with `Text.rich`. Each word is a `TextSpan` with a `TapGestureRecognizer`. Create the
   recognizers in a `StatefulWidget` and dispose them. Use a subtle dotted underline on words
   that have a gloss.
3. On tap: find the gloss by `form.toLowerCase()`. If none is found, call `lookup`. Show a modal bottom sheet:

```
 pongo                         verb
 ─────────────────────────────────────
 I get (you) / I put
 1st person present of "poner". In a bar,
 "¿Qué te pongo?" means "What can I get you?"
 Base form: poner
 [ + Add to flashcards ]   [ Translate sentence ]
```

4. **Add to flashcards** inserts into `flashcards` (the client has CRUD):
   `front = lemma`, `back = translation`, `context_sentence = message.text`, `source = 'word'`.
   Use `upsert` with `onConflict: 'user_id,front'`, so tapping twice doesn't duplicate.

### Code changes

| File | Change |
| --- | --- |
| `supabase/functions/converse/index.ts` | `glosses` in schema, `Turn`, Gemini validation, saved meta; `lookup` action |
| `supabase/migrations/…_word_lookups.sql` | `word_glosses` cache, `flashcards.source` |
| `app/lib/features/conversation/domain/chat_message.dart` | `Gloss` class; `ChatMessage.glosses` from `meta['glosses']` |
| `app/lib/features/conversation/data/conversation_repository.dart` | `lookup(word, sentence)` |
| `app/lib/features/conversation/presentation/tappable_spanish_text.dart` (new) | Tokeniser + `Text.rich` with recognizers |
| `app/lib/features/conversation/presentation/word_sheet.dart` (new) | Bottom sheet + add-to-flashcards |
| `conversation_screen.dart` | Use `TappableSpanishText` in `_Bubble`; move sentence translation to a small button |

## Level tie-in (doc 05)

At A1–A2, show the gloss underline on every word and auto-show the sentence translation after 2
failed attempts. At B2+, hide underlines (words are still tappable) and put the English `meaning` behind
a "More" link, so learners lean on context first.
