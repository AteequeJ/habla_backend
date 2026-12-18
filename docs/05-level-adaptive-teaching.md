# Level-adaptive teaching

**Goal:** every reply, correction and scenario matches the learner's CEFR level (A1–C2). The level
is raised as the learner proves they can handle more.

## Status

Built (2026-12-09): self-pick onboarding, level chip, per-level rules (`LEVEL_RULES` in `converse`),
weak spots, per-level correction cap, home grouping (Your level / Challenge / Review). Not built:
placement chat (step 1.4) and auto progression (step 4).

## Original gap

`buildSystemPrompt` already receives `profiles.cefr_level`. But nothing ever sets that column:
there is no onboarding or placement. So every learner is taught at the scenario's `cefr_min`, and the
prompt describes the level only as a label ("Level: A2"). A label alone does not change much in
the model's output.

## Design

### 1. Get a level (onboarding)

1. After first sign-in, if `profiles.cefr_level is null` → route to `/onboarding/level`.
2. The screen offers six cards with "can-do" descriptions (see table), plus "Not sure — take a 3-minute chat test".
3. Picking a card writes `cefr_level` directly (clients may update it; RLS allows it), with `level_source = 'self'`.
4. "Not sure" starts a `placement` session (`kind = 'placement'`, new `converse` action
   `start_placement`). The tutor asks 6–8 questions that get harder each turn. The final turn returns
   `{ placed_level }` and the function writes it with `level_source = 'placement'`.

### 2. Teach at that level (prompt)

Replace the single "Level: X" line with a per-level rule block, kept as a table in `converse`:

| Level | Learner can… | Tutor reply rules | Corrections | English support |
| --- | --- | --- | --- | --- |
| A1 | Greet, order, numbers, basic needs | 1–2 sentences, ≤ 8 words each; present tense; top-500 words; repeat key words | Only errors that block meaning; max 1 per turn | Offer the key word in English in parentheses when the learner is stuck |
| A2 | Simple routine tasks, past events | 1–3 short sentences; present, `ir a` + inf, simple preterite; top-1500 words | Max 2; skip accents | Only if the learner writes in English |
| B1 | Handle travel, opinions, plans | 2–3 sentences; preterite/imperfect, future, simple subjunctive after `querer que` | Max 3; include ser/estar, por/para | None unless asked |
| B2 | Argue, explain, abstract topics | Natural length; full subjunctive, conditionals, idioms of the region | All real errors incl. register | None |
| C1–C2 | Nuance, humour, fast speech | Native-like, colloquialisms, slang of the character's region | All, incl. style and naturalness ("sounds more natural: …") | None |

Also pass the learner's **top 3 `error_profile` categories**. Then the tutor can steer the scene toward
practising them, e.g. more ser/estar opportunities for someone who keeps mixing them up.

Prompt sketch (in `buildSystemPrompt`):

```ts
const rules = LEVEL_RULES[learnerLevel];   // the row above
`## The learner
Level: ${learnerLevel}. They can: ${rules.canDo}
Weak spots to give practice on (don't lecture): ${weakSpots.join(", ") || "none yet"}

## Language you may use
${rules.reply}
## Corrections
${rules.corrections}
## English
${rules.english}`
```

If the scenario range is above the learner (`learnerLevel < cefr_min`), still run it, but use the
learner's level for the language and add "simplify; the learner is below this scene's level".

### 3. Choose scenarios by level

- Home list: group as **Your level** (`cefr_min ≤ level ≤ cefr_max`), **Challenge** (above), and **Review** (below).
- Show a level chip on the home app bar. Tapping it opens the level picker, so learners can change it any time.

### 4. Move up (auto progression)

The level goes up (with a confirmation dialog) when **both** of these hold:
- ≥ 3 scenarios at the learner's level have `best_result = 'achieved'`.
- Over the last 30 user turns, the share of turns with corrections is < 25%.

Compute this in `converse` after `completeSession`. Return `level_up_suggested: "B1"` in the reply
response. The app shows "Ready for B1?" and, on Accept, updates `profiles.cefr_level`
(`level_source = 'auto'`). Never move a learner down automatically. Instead, suggest the Review list.

## Changes checklist

- [x] Migration `level_fields` (doc 03)
- [x] `converse`: `LEVEL_RULES`, weak-spot query, new prompt block, `sessions.cefr_level` on start
- [ ] `converse`: `start_placement` action + `placed_level` field in a placement-only schema
- [ ] `converse`: progression check → `level_up_suggested`
- [x] App: `/onboarding/level` route + redirect when level is null
- [x] App: level chip + picker; home list grouping
- [ ] App: level-up dialog
