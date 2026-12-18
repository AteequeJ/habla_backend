# Flashcards (Repasar)

Learners review two kinds of cards, both made from their own chats:

| Kind | Made when | Front | Back |
| --- | --- | --- | --- |
| Word (`source='word'`) | The learner taps a word → "Add to flashcards" (app) | Spanish base form (`mercado`) | English translation + meaning, example sentence |
| Mistake (`source='error'`) | Every correction in a reply (`recordErrors` in `converse`) | What they wrote (`yo va`), struck through, with their full message | The fix (`yo fui`) + explanation |

One card per `(user_id, front)`: adding the same word or repeating the same mistake doesn't create a
second card (upsert with `ignoreDuplicates`).

## Scheduling

The app schedules reviews with [FSRS](https://github.com/open-spaced-repetition/dart-fsrs)
(`package:fsrs`, default parameters, 90% target retention). Ratings: Otra vez / Difícil / Bien / Fácil;
each button shows when the card would come back. Cards rated "Otra vez" return at the end of the
same session. A session is at most 20 cards (`sessionSize`).

FSRS state is stored on the `flashcards` row and updated by the app (RLS: own rows only):

| Column | Meaning |
| --- | --- |
| `state` | 0 new, 1 learning, 2 review, 3 relearning |
| `learning_step` | FSRS (re)learning step; null in review |
| `stability`, `difficulty` | FSRS memory model |
| `due`, `last_review` | When it's due next / was last reviewed |
| `reps`, `lapses`, `elapsed_days`, `scheduled_days` | Stats |
| `note` | Word meaning or correction explanation |

Migration: `20261210100000_flashcard_review.sql` (adds `note`, `learning_step`).

## App

| File | Role |
| --- | --- |
| `features/review/domain/flashcard.dart` | `Flashcard`, FSRS conversion, `reviewUpdate`, interval preview |
| `features/review/data/flashcards_repository.dart` | `due()`, `counts()`, `review()`, `delete()`; `cardCountsProvider` |
| `features/review/presentation/review_screen.dart` | Overview (due count) → flip card → rate → done |

Entry point: the cards icon in the Chats header, with a badge showing how many are due (`/review`).

Ideas for later: a daily reminder when cards are due, a "type the answer" mode, and showing a
weak-spot card set ("ser/estar") before a chat.
