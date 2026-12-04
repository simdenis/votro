-- 063: laws.law_kind — «Caracterul legii» from the senat.ro fișă (scraper/law_kind.py).
-- Decides the adoption threshold the vote slides show: an ordinary law needs a
-- majority of those present, an organic law a majority of all members.
alter table public.laws add column if not exists law_kind text
  check (law_kind in ('ordinara', 'organica'));
