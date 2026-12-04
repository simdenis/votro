-- 061: count only votes with a public roll call in the presence denominator.
--
-- votes holds entries nobody can be "present" at in our data: cdep attendance
-- tests («Prezență - Vot test», «Proba»), joint sittings that slipped through,
-- Senate secret ballots (simple motions publish no nominal list) and votes whose
-- roll call failed to store. All counted as "held" and lowered every member's
-- presence (63 Camera + 12 Senate rows on 3 Dec 2026). A vote now counts only
-- if it has at least one politician_votes row. party_absence reads these views
-- and follows automatically.
--
-- politician_monthly_absences (036) gets the same rule, and its participation
-- count drops Senate rows marked 'absent', which it was counting as present.
--
-- Views re-created verbatim from 053 plus the exists() line in each
-- denominator subquery. After running: select refresh_monthly_absences();

create or replace view public.senator_stats with (security_invoker = true) as
select
    pol.id                          as politician_id,
    pol.name,
    pol.first_name,
    p.id                            as party_id,
    p.name                          as party_name,
    p.abbreviation                  as party_abbr,
    coalesce(p.color, '#9e9e9e')    as party_color,
    count(pv.*)                     as total_votes,
    count(pv.*) filter (where pv.vote_choice = 'for')           as votes_for,
    count(pv.*) filter (where pv.vote_choice = 'against')       as votes_against,
    count(pv.*) filter (where pv.vote_choice = 'abstention')    as votes_abstention,
    count(pv.*) filter (where pv.vote_choice in ('absent', 'not_voted')) as votes_absent,
    count(pv.*) filter (where pv.party_line_deviation = true)   as deviations,
    round(
        count(pv.*) filter (where pv.party_line_deviation = true)::numeric
        / nullif(count(pv.*) filter (where pv.vote_choice in ('for','against','abstention')), 0)
        * 100, 1
    ) as deviation_pct,
    least(100.0, round(
        count(pv.*) filter (where pv.vote_choice in ('for','against','abstention','not_voted'))::numeric
        / nullif((
            select count(*) from public.votes v2
            where v2.chamber = pol.chamber
              and v2.vote_date >= coalesce(pol.mandate_start, min(v.vote_date))
              and (pol.mandate_end is null or v2.vote_date <= pol.mandate_end)
              and exists (select 1 from public.politician_votes rc where rc.vote_id = v2.id)
        ), 0)
        * 100, 1
    )) as presence_pct,
    pol.active,
    pol.county,
    pol.gov_role,
    count(pv.*) filter (where pv.vote_choice = 'not_voted') as votes_not_voted,
    (
        select count(*) from public.votes v2
        where v2.chamber = pol.chamber
          and v2.vote_date >= coalesce(pol.mandate_start, min(v.vote_date))
          and (pol.mandate_end is null or v2.vote_date <= pol.mandate_end)
          and exists (select 1 from public.politician_votes rc where rc.vote_id = v2.id)
    ) as chamber_votes,
    pol.context_note,
    pol.context_note_url
from public.politicians pol
join public.parties p on p.id = pol.party_id
left join public.politician_votes pv on pv.politician_id = pol.id
left join public.votes v on v.id = pv.vote_id
where pol.chamber = 'senate'
group by pol.id, pol.name, pol.first_name, pol.chamber, pol.mandate_start, pol.mandate_end,
         pol.active, pol.county, pol.gov_role, pol.context_note, pol.context_note_url,
         p.id, p.name, p.abbreviation, p.color;

create or replace view public.deputy_stats with (security_invoker = true) as
select
    pol.id                          as politician_id,
    pol.name,
    pol.first_name,
    p.id                            as party_id,
    p.name                          as party_name,
    p.abbreviation                  as party_abbr,
    coalesce(p.color, '#9e9e9e')    as party_color,
    count(pv.*)                     as total_votes,
    count(pv.*) filter (where pv.vote_choice = 'for')           as votes_for,
    count(pv.*) filter (where pv.vote_choice = 'against')       as votes_against,
    count(pv.*) filter (where pv.vote_choice = 'abstention')    as votes_abstention,
    count(pv.*) filter (where pv.vote_choice in ('absent', 'not_voted')) as votes_absent,
    count(pv.*) filter (where pv.party_line_deviation = true)   as deviations,
    round(
        count(pv.*) filter (where pv.party_line_deviation = true)::numeric
        / nullif(count(pv.*) filter (where pv.vote_choice in ('for','against','abstention')), 0)
        * 100, 1
    ) as deviation_pct,
    least(100.0, round(
        count(pv.*) filter (where pv.vote_choice in ('for','against','abstention','not_voted'))::numeric
        / nullif((
            select count(*) from public.votes v2
            where v2.chamber = pol.chamber
              and v2.vote_date >= coalesce(pol.mandate_start, min(v.vote_date))
              and (pol.mandate_end is null or v2.vote_date <= pol.mandate_end)
              and exists (select 1 from public.politician_votes rc where rc.vote_id = v2.id)
        ), 0)
        * 100, 1
    )) as presence_pct,
    pol.active,
    pol.county,
    pol.gov_role,
    count(pv.*) filter (where pv.vote_choice = 'not_voted') as votes_not_voted,
    (
        select count(*) from public.votes v2
        where v2.chamber = pol.chamber
          and v2.vote_date >= coalesce(pol.mandate_start, min(v.vote_date))
          and (pol.mandate_end is null or v2.vote_date <= pol.mandate_end)
          and exists (select 1 from public.politician_votes rc where rc.vote_id = v2.id)
    ) as chamber_votes,
    pol.context_note,
    pol.context_note_url
from public.politicians pol
join public.parties p on p.id = pol.party_id
left join public.politician_votes pv on pv.politician_id = pol.id
left join public.votes v on v.id = pv.vote_id
where pol.chamber = 'deputies'
group by pol.id, pol.name, pol.first_name, pol.chamber, pol.mandate_start, pol.mandate_end,
         pol.active, pol.county, pol.gov_role, pol.context_note, pol.context_note_url,
         p.id, p.name, p.abbreviation, p.color;

-- ── monthly absences (036) with the same denominator rule ──────────────────
DROP MATERIALIZED VIEW IF EXISTS politician_monthly_absences;
CREATE MATERIALIZED VIEW politician_monthly_absences AS
WITH held AS (
    SELECT chamber, TO_CHAR(vote_date, 'YYYY-MM') AS month, COUNT(*) AS held
    FROM votes v
    WHERE EXISTS (SELECT 1 FROM politician_votes rc WHERE rc.vote_id = v.id)
    GROUP BY 1, 2
),
part AS (
    SELECT pv.politician_id, v.chamber, TO_CHAR(v.vote_date, 'YYYY-MM') AS month,
           COUNT(*) AS present
    FROM politician_votes pv
    JOIN votes v ON v.id = pv.vote_id
    WHERE pv.vote_choice <> 'absent'
    GROUP BY 1, 2, 3
)
SELECT
    p.id                                   AS politician_id,
    p.name,
    p.first_name,
    p.chamber,
    pa.abbreviation                        AS party_abbr,
    pa.color                               AS party_color,
    p.active,
    p.gov_role,
    p.context_note,
    p.mandate_start,
    h.month,
    h.held,
    COALESCE(pt.present, 0)                AS present,
    h.held - COALESCE(pt.present, 0)       AS absent,
    ROUND((h.held - COALESCE(pt.present, 0))::NUMERIC / h.held * 100, 0) AS absence_pct
FROM politicians p
JOIN held h  ON h.chamber = p.chamber
LEFT JOIN part pt ON pt.politician_id = p.id AND pt.month = h.month AND pt.chamber = p.chamber
LEFT JOIN parties pa ON pa.id = p.party_id
WHERE h.held > 0;

CREATE UNIQUE INDEX ON politician_monthly_absences (politician_id, month);
GRANT SELECT ON politician_monthly_absences TO anon;
