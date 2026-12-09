-- Tap-to-translate (docs/06-tap-to-translate.md): cards come from corrections or from tapped words.
alter table public.flashcards
  add column source text not null default 'error' check (source in ('error', 'word'));
