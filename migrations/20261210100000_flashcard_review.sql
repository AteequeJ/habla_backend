-- Flashcard review (docs/10-flashcards.md).
-- Cards come from tapped words (app) and from corrections (converse function). The app schedules
-- reviews with FSRS (package:fsrs) and writes the new state back.

alter table public.flashcards
  add column note text,                -- error cards: the correction's explanation
  add column learning_step smallint;   -- FSRS learning/relearning step (null in review state)

-- Mistake cards are keyed by the learner's wrong phrase; one card per phrase.
comment on column public.flashcards.front is
  'word cards: the lemma (Spanish); error cards: the learner''s wrong phrase';
comment on column public.flashcards.back is
  'word cards: English translation; error cards: the corrected phrase';
