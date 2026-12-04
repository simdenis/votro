-- 062: laws.pro_contra — slide 2 of a law carousel (scraper/law_procon.py):
-- what the law does, the sponsors' argument (expunere de motive), the objection
-- (a negative opinion on the senat.ro fișă, attributed), who it affects, plus the
-- opinions/votes facts parsed from the fișă and our DB. og/summarycard renders it
-- when present. Read by anon through the existing laws SELECT policy.
alter table public.laws add column if not exists pro_contra jsonb;
