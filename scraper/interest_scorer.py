"""Public-interest scores for laws (1-100), via Gemini — the post-selection signal.

Rates how interesting each law is to an ordinary Romanian citizen, from the
title + AI summary + category (text-only, no PDF). Scores land in
laws.interest_score with a one-line justification in laws.interest_reason
(doubles as caption inspiration for Instagram posts).

Batched: ~12 laws per request with JSON output, so a 500-law backlog is ~40
requests. Incremental & resumable like the summarizer: only laws without a
score we haven't checked, stamps interest_checked_at, stops cleanly on a
persistent 429. GEMINI_API_KEY may hold comma-separated keys (rotates on
daily-quota exhaustion).

Env: GEMINI_API_KEY, SUPABASE_URL, SUPABASE_KEY.
Usage:
    python interest_scorer.py [--limit N] [--redo CODE] [--dry-run]
"""
from __future__ import annotations

import argparse
import datetime
import json
import logging
import os
import re
import time

import requests
from dotenv import load_dotenv

from paging import rest_all

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("interest")

MODEL = "gemini-2.5-flash"
GEMINI_URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
BATCH = 12
_DELAY = 6.5  # stay under the ~10 requests/min free-tier limit

PROMPT = (
    "Ești editor la o publicație românească de transparență parlamentară, pe "
    "Instagram, pentru public larg. Pentru fiecare lege de mai jos dă:\n"
    "1) score: scor de interes public 1-100 — cât de mult i-ar păsa unui "
    "cetățean obișnuit (nu jurist, nu funcționar).\n"
    "   Repere: 80-100 lovește direct viața multor oameni (bani, taxe, pensii, "
    "salarii, sănătate, școală, prețuri, amenzi, drepturi, animale de companie) "
    "sau e subiect fierbinte; 50-79 afectează grupuri mari; 20-49 "
    "tehnic-administrativă; 1-19 rutină birocratică.\n"
    "2) reason: max 15 cuvinte, în română, de ce scorul.\n"
    "3) headline: un titlu SCURT (max 10 cuvinte), în română simplă, care "
    "spune MECANISMUL: ce regulă se schimbă și pentru cine, nu efectul promis. "
    "Ca un rezumat sec de bibliotecă parlamentară, nu ca o reclamă. Fără cod "
    "de lege, fără ghilimele. NU prelua beneficiile invocate de inițiatori "
    "(«mai bune», «mai mari», «protejați», «sprijin») și niciun adjectiv care "
    "evaluează. Exemple bune: Fundațiile pot deschide sucursale / "
    "Motocicletele pot circula pe benzile de autobuz / Admiterea la liceu doar "
    "după Evaluarea Națională / Efectivele maxime pe clasă și plata orelor, "
    "modificate. Exemple greșite: Clase mai mici și salarii mai bune în "
    "educație (preia promisiunea) / Pensii mai mari pentru cei cu venituri "
    "mici (efect, nu mecanism). O singură propoziție, fără două puncte, fără "
    "cratimă lungă (—), fără emoji. NU începe cu «Schimbări», «Modificări», "
    "«Reguli noi», «Noi reguli», «Lege nouă». "
    "GRAMATICĂ: recitește fiecare cuvânt cu diacritice. După «pot»/«poate» verbul stă la infinitiv fără «a» și fără diacritică în plus: «pot parca», nu «pot… parcă» («parcă» înseamnă «ca și cum»). La fel: «să» nu «sa», «în» nu «in», «și» nu «si», «țară» nu «tara». Mai multe verbe după «pot» se leagă cu «și» tot la infinitiv: «pot folosi benzile și parca pe trotuar».\n"
    "IMPORTANT: nu amesteca legile între ele — headline-ul și reason-ul unei "
    "legi trebuie să reiasă STRICT din titlul și rezumatul ACELEI legi, nu din "
    "temele altor legi din listă. Dacă titlul nu spune clar despre ce e legea, "
    "nu inventa un subiect.\n"
    "Răspunde STRICT cu JSON: o listă de obiecte "
    '{"code": "...", "score": N, "reason": "...", "headline": "..."}. '
    "Un obiect pentru fiecare lege, în ordinea dată, fără alt text.\n\n"
    "Legile:\n"
)


# A title that is just the registry code + vote boilerplate ("PL 530/2026 -
# vot final") means cdep's vote subject carried no actual title. Scoring it
# produces a generic headline ("Lege nouă: ce se schimbă?") that would embarrass
# us on the homepage — skip, unstamped, so the law is rescored once a real
# title lands (resolve_plx / senat scraper).
_NO_REAL_TITLE = re.compile(
    # "PH CD 53/2026 - Vot final adoptare" and friends: anything after "vot
    # final" is still vote boilerplate ("adoptare", "respingere"), not a title.
    r"^\s*(?:PL-?x?|PLCD|PHCD|PH\s*CD|PL)\s*[\d/]+\s*-?\s*(?:vot\s+final.*)?$",
    re.IGNORECASE,
)


# A Chamber hotărâre "privind adoptarea opiniei referitoare la Comunicarea
# Comisiei…" is a non-binding opinion on an EU document: nothing changes for
# anyone in Romania. Gemini scores them 80-90 anyway, because it reads the
# subject matter (defence, energy, migration) and not the instrument — which
# put procedural formalities at the top of the homepage's "Interes" sort and of
# the Instagram post-candidate list. Deterministic cap rather than more prompt:
# the rule is structural, and an LLM has already shown it cannot hold it.
_EU_OPINION = re.compile(r"adoptarea opiniei|opiniei referitoare la", re.IGNORECASE)
_EU_OPINION_CAP = 25


def cap_procedural(code: str, title: str, score: int) -> int:
    """Ceiling for instruments that cannot affect a citizen, whatever they discuss."""
    if code.upper().startswith("PHCD") and _EU_OPINION.search(title or ""):
        return min(score, _EU_OPINION_CAP)
    return score


class RateLimited(Exception):
    pass


# ── Haiku fallback ────────────────────────────────────────────────────────────
# Same prompt and batch shape, Anthropic Haiku instead of Gemini — used when
# every Gemini key is rate-limited (same pattern as pending_bills_scorer).
# Structured outputs enforce the JSON contract the Gemini path parses by hand.
_HAIKU_MODEL = "claude-haiku-4-5"
_HAIKU_SCHEMA = {
    "type": "object",
    "properties": {"items": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "code": {"type": "string"},
            "score": {"type": "integer"},
            "reason": {"type": "string"},
            "headline": {"type": "string"},
        },
        "required": ["code", "score", "reason", "headline"],
        "additionalProperties": False,
    }}},
    "required": ["items"],
    "additionalProperties": False,
}


_SLOP_HEADLINE = re.compile(r":|—|^(Schimbări|Modificări|Reguli noi|Noi reguli|Lege nouă)")
_RETRY_MODEL = "claude-sonnet-5-5"


def slop_headline(h: str | None) -> bool:
    """A headline that breaks the prompt's style rules (colon, em dash, empty opener)."""
    return bool(h and _SLOP_HEADLINE.search(h))


def haiku_scores(client, laws: list[dict], model: str = _HAIKU_MODEL) -> dict[str, dict]:
    import anthropic

    lines = []
    for l in laws:
        summary = (l.get("summary") or "").replace("\n", " ").strip()
        cat = l.get("law_category") or "necategorizată"
        lines.append(f"- {l['code']} | {cat} | {l['title'][:400]}" + (f" | Rezumat: {summary}" if summary else ""))
    try:
        resp = client.messages.create(
            model=model,
            max_tokens=4000,
            output_config={"format": {"type": "json_schema", "schema": _HAIKU_SCHEMA}},
            messages=[{"role": "user", "content": PROMPT + "\n".join(lines)}],
        )
    except anthropic.APIError as e:
        log.warning("haiku error: %s", e)
        return {}
    if resp.stop_reason == "refusal":
        return {}
    try:
        items = json.loads(next(b.text for b in resp.content if b.type == "text"))["items"]
    except (StopIteration, KeyError, json.JSONDecodeError) as e:
        log.warning("unparseable haiku response: %s", e)
        return {}
    out: dict[str, dict] = {}
    for it in items:
        out[it["code"].strip()] = {
            "score": max(1, min(100, int(it["score"]))),
            "reason": (it.get("reason") or "").strip()[:200] or None,
            "headline": (it.get("headline") or "").strip()[:120] or None,
        }
    return out


def gemini_scores(api_key: str, laws: list[dict]) -> dict[str, dict]:
    lines = []
    for l in laws:
        summary = (l.get("summary") or "").replace("\n", " ").strip()
        cat = l.get("law_category") or "necategorizată"
        lines.append(f"- {l['code']} | {cat} | {l['title'][:400]}" + (f" | Rezumat: {summary}" if summary else ""))
    body = {
        "contents": [{"parts": [{"text": PROMPT + "\n".join(lines)}]}],
        "generationConfig": {
            "temperature": 0,
            "maxOutputTokens": 4000,
            "responseMimeType": "application/json",
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }
    for wait_try in range(4):
        r = requests.post(GEMINI_URL, params={"key": api_key}, json=body, timeout=120)
        if r.status_code != 429:
            break
        if wait_try == 3:
            raise RateLimited(r.text[:200])
        log.info("429 — waiting 60s for the rate-limit window (try %d)", wait_try + 1)
        time.sleep(60)
    if not r.ok:
        log.warning("gemini error %s: %s", r.status_code, r.text[:150])
        return {}
    try:
        text = r.json()["candidates"][0]["content"]["parts"][0]["text"]
        items = json.loads(text)
    except (KeyError, IndexError, json.JSONDecodeError) as e:
        log.warning("unparseable response: %s", e)
        return {}
    out: dict[str, dict] = {}
    for it in items:
        code, score = it.get("code"), it.get("score")
        if not code or not isinstance(score, (int, float)):
            continue
        out[code.strip()] = {
            "score": max(1, min(100, int(score))),
            "reason": (it.get("reason") or "").strip()[:200] or None,
            "headline": (it.get("headline") or "").strip()[:120] or None,
        }
    return out


class Store:
    def __init__(self, url: str, key: str) -> None:
        self.url = url.rstrip("/")
        self.h = {"apikey": key, "Authorization": f"Bearer {key}"}

    def get(self, table: str, **params: str) -> list[dict]:
        r = requests.get(f"{self.url}/rest/v1/{table}", params=params, headers=self.h, timeout=30)
        r.raise_for_status()
        return r.json()

    def laws_to_process(self, limit: int, only: str | None) -> list[dict]:
        sel = "id,code,title,summary,law_category"
        if only:
            return self.get("laws", select=sel, code=f"eq.{only}", limit="1")
        # anything missing a score OR a headline (added by migration 039) —
        # so the headline backfills onto already-scored laws too. Paged, so a
        # --limit above 1000 means what it says.
        return rest_all(self.get, "laws", select=sel, order="code.desc", total=limit,
                        **{"or": "(interest_score.is.null,headline.is.null)"})

    def save(self, law_id: str, hit: dict | None) -> None:
        payload = {
            "interest_score": hit["score"] if hit else None,
            "interest_reason": hit["reason"] if hit else None,
            "headline": hit["headline"] if hit else None,
            "interest_checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
        r = requests.patch(f"{self.url}/rest/v1/laws", params={"id": f"eq.{law_id}"},
                           headers={**self.h, "Content-Type": "application/json"},
                           json=payload, timeout=30)
        r.raise_for_status()


def main() -> None:
    load_dotenv()
    ap = argparse.ArgumentParser(description="Public-interest law scores via Gemini")
    ap.add_argument("--limit", type=int, default=600, help="max laws this run")
    ap.add_argument("--redo", metavar="CODE", help="re-score one law by code")
    ap.add_argument("--dry-run", action="store_true", help="print, don't write")
    ap.add_argument("--haiku", action="store_true", help="skip Gemini, score on Claude Haiku (needs ANTHROPIC_API_KEY)")
    args = ap.parse_args()

    keys = [] if args.haiku else [k.strip() for k in os.environ.get("GEMINI_API_KEY", "").split(",") if k.strip()]
    if not keys and not (args.haiku and os.environ.get("ANTHROPIC_API_KEY")):
        log.info("GEMINI_API_KEY not set — skipping interest scoring")
        return
    url, sb_key = os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_KEY", "")
    if not url or not sb_key:
        raise SystemExit("SUPABASE_URL and SUPABASE_KEY must be set")

    store = Store(url, sb_key)
    laws = store.laws_to_process(args.limit, args.redo)
    skipped = [l for l in laws if _NO_REAL_TITLE.match(l.get("title") or "")]
    if skipped:
        log.info("skipping %d law(s) with boilerplate-only titles: %s",
                 len(skipped), ", ".join(l["code"] for l in skipped[:5]))
        laws = [l for l in laws if not _NO_REAL_TITLE.match(l.get("title") or "")]
    if not laws:
        log.info("nothing to score")
        return
    log.info("scoring %d laws in batches of %d", len(laws), BATCH)

    haiku = None
    if os.environ.get("ANTHROPIC_API_KEY"):
        import anthropic
        haiku = anthropic.Anthropic()

    ki = 0
    scored = failed = 0
    for i in range(0, len(laws), BATCH):
        batch = laws[i:i + BATCH]
        if haiku is not None and ki >= len(keys):
            scores = haiku_scores(haiku, batch)
        else:
            while ki < len(keys):
                try:
                    scores = gemini_scores(keys[ki], batch)
                    break
                except RateLimited:
                    ki += 1
                    if ki < len(keys):
                        log.info("rotating to Gemini key #%d", ki + 1)
            if ki >= len(keys):
                # Gemini is out for the day — finish on Haiku, or stop cleanly.
                if haiku is None:
                    log.warning("all Gemini keys rate-limited — stopping; next run resumes")
                    log.info("done: %d scored, %d failed", scored, failed)
                    return
                log.info("all Gemini keys rate-limited — continuing with %s", _HAIKU_MODEL)
                scores = haiku_scores(haiku, batch)
        # a headline that ignores the style rules gets one retry on a stronger model
        redo = [l for l in batch if slop_headline((scores.get(l["code"]) or {}).get("headline"))]
        if redo and haiku is not None:
            retry = haiku_scores(haiku, redo, _RETRY_MODEL)
            for l in redo:
                h = (retry.get(l["code"]) or {}).get("headline")
                if h and not slop_headline(h):
                    scores[l["code"]]["headline"] = h
                else:
                    scores[l["code"]]["headline"] = None  # no headline beats a sloppy one; the card falls back
        for l in batch:
            hit = scores.get(l["code"])
            if hit:
                hit["score"] = cap_procedural(l["code"], l.get("title") or "", hit["score"])
            if args.dry_run:
                print(f"{l['code']}: {hit['score'] if hit else '—'}  ⟨{hit['headline'] if hit else '—'}⟩  {hit['reason'] if hit else '(no score)'}")
                continue
            store.save(l["id"], hit)
            scored += 1 if hit else 0
            failed += 0 if hit else 1
        time.sleep(_DELAY)
    log.info("done: %d scored, %d failed", scored, failed)


if __name__ == "__main__":
    main()
