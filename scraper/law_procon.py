"""Pro / contra for a law: the slide-2 card of a law carousel (og/argscard).

Four short blocks, each tied to a source a reader can check:
  ce_face   what the law does          ← the law text (final form when there is one)
  pentru    the sponsors' argument     ← the expunere de motive, attributed to them
  contra    the objection              ← a NEGATIVE opinion/report on the senat.ro fișă
                                         (Consiliul Legislativ, CES, CSM, Consiliul Fiscal,
                                         a committee…), always naming that body
  pe_cine   who it affects             ← the law text

Facts never come from the model: the list of opinions (organ + favorabil/negativ)
is parsed from the fișă, and the vote tallies / parties that voted against come
from our DB. When there is no negative opinion the model writes no «contra»; the
card then states the facts («Nicio obiecție oficială», or who voted against). The
model is never asked WHY someone voted against: we hold no source for that.

Stored in laws.pro_contra (migration 062):
  {"titlu", "ce_face", "pentru", "contra", "contra_sursa", "pe_cine",
   "avize": [{"organ", "verdict"}], "comisii": {"favorabil": n, "negativ": n},
   "voturi": [{"camera", "pentru", "impotriva", "abtineri", "partide_contra": [...]}],
   "surse": [...], "model", "at"}

Usage:
    python law_procon.py [--code L10/2026] [--limit N] [--force] [--dry-run] [--out f.jsonl]
Default scope: laws whose decisive vote was in the last 30 days (what the autopilot posts).
Env: ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_KEY.
"""
from __future__ import annotations

import argparse
import base64
import datetime as dt
import html
import json
import logging
import os
import re
import sys
import time

import requests
from urllib.parse import urljoin
from dotenv import load_dotenv

import gemini_summarizer as g
from law_explainer import TEXT_FORMS, TEXT_LABEL, _plain, first_pages, senat_pdf

log = logging.getLogger("law-procon")
MODEL = os.environ.get("PROCON_MODEL", "claude-sonnet-5-5")
FISA = "https://www.senat.ro/legis/lista.aspx"
MAX_DOC_BYTES = 8_000_000
MAX_CONTRA_DOCS = 3

GENITIVE = {
    "Consiliul Legislativ": "Consiliului Legislativ", "Consiliul Economic și Social": "Consiliului Economic și Social",
    "Consiliul Superior al Magistraturii": "Consiliului Superior al Magistraturii", "Consiliul Fiscal": "Consiliului Fiscal",
    "Consiliul Concurenței": "Consiliului Concurenței", "Guvernul": "Guvernului",
}

# Bodies whose opinion is shown by name; committees are only counted.
ORGANS = [
    ("Consiliul Legislativ", r"Consiliul(ui)? Legislativ"),
    ("Consiliul Economic și Social", r"Consiliul(ui)? Economic [șş]i Social"),
    ("Consiliul Superior al Magistraturii", r"Consiliul(ui)? Superior al Magistraturii"),
    ("Consiliul Fiscal", r"Consiliul(ui)? Fiscal"),
    ("Consiliul Concurenței", r"Consiliul(ui)? Concuren[țţ]ei"),
    ("Guvernul", r"(punct(ul)? de vedere|opinia) (al |a )?Guvernului|Guvernul .*punct"),
]

SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["titlu", "ce_face", "pentru", "contra", "contra_sursa", "pe_cine"],
    "properties": {
        "titlu": {"type": "string"},
        "ce_face": {"type": "string"},
        "pentru": {"type": "string"},
        "contra": {"type": ["string", "null"]},
        "contra_sursa": {"type": ["string", "null"]},
        "pe_cine": {"type": "string"},
    },
}

PROMPT = """Primești documentele oficiale ale unei legi românești. Scrie conținutul unui slide de Instagram care explică legea neutru, cu argumente pentru și împotrivă, fiecare legat de sursa lui. Răspunde STRICT cu JSON după schemă.

DOCUMENTE: [1] textul legii ({form}). {docs}

REGULI DE SURSĂ (neutralitate, obligatorii):
- «titlu» (max 60 de caractere, fără două puncte, o propoziție simplă), «ce_face» și «pe_cine» descriu DOAR ce scrie în [1].
- «pentru» redă argumentul INIȚIATORILOR din expunerea de motive, atribuit lor: începe cu «Inițiatorii spun că» sau «Inițiatorii vor să». Nu-l prezenta ca fapt. Dacă nu ai expunerea de motive, scrie argumentul care reiese din [1], tot atribuit: «Legea urmărește să».
- «contra» redă DOAR obiecția principală dintr-un aviz sau raport NEGATIV primit mai jos, atribuită organului care a formulat-o («Consiliul Legislativ avertizează că…»). «contra_sursa» = numele scurt al documentului («avizul Consiliului Legislativ»). Dacă nu primești niciun aviz sau raport negativ: «contra» și «contra_sursa» = null. Nu inventa obiecții, nu ghici motivele celor care au votat împotrivă. Dacă documentul negativ nu dă motive, scrie doar «<Organul> a dat aviz negativ, fără să-și explice motivele.»
- Fără numere de articole sau trimiteri la alte legi («art. 142», «Legea 303/2022»): spune ce înseamnă, pe înțelesul oricui.
- Fără adjective de evaluare («important», «controversat», «benefic»), fără cifre care nu apar în documente.

GRAMATICĂ: recitește fiecare cuvânt cu diacritice. După «pot»/«poate» verbul stă la infinitiv fără «a» și fără diacritică în plus: «pot parca», nu «pot… parcă» («parcă» înseamnă «ca și cum»). La fel: «să» nu «sa», «în» nu «in», «și» nu «si», «țară» nu «tara». Mai multe verbe după «pot» se leagă cu «și» tot la infinitiv: «pot folosi benzile și parca pe trotuar».
STIL: propoziții scurte, limbaj de zi cu zi, diacritice corecte, fără liniuțe de dialog sau punct și virgulă. Fiecare câmp max 170 de caractere (pe_cine max 110). Timpul verbal: prezent pentru ce face legea («Medicul verifică…»).

Titlul oficial: {title}
{avize}"""


# ── the senat.ro fișă ───────────────────────────────────────────────────────
def fisa_rows(code: str) -> list[dict]:
    """[{date, text, links}] for every row of the fișă that carries a document."""
    m = g.CODE_RE.match(code.strip())
    if not m:
        return []
    for attempt in range(3):
        try:
            r = requests.get(FISA, params={"nr_cls": f"L{int(m.group(1))}", "an_cls": m.group(2)}, timeout=40)
            if r.ok and "lista" in r.text.lower():
                break
        except requests.RequestException:
            pass
        time.sleep(3 * (attempt + 1))
    else:
        return []
    rows = []
    for tr in re.findall(r"<tr.*?</tr>", r.text, flags=re.S):
        text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", tr))).strip()
        links = []
        for href in re.findall(r'href="([^"]+?\.pdf)(?:\?[^"]*)?"', tr, flags=re.I):
            links.append(urljoin(FISA, html.unescape(href)).replace("http://", "https://"))
        if links or "aviz" in text.lower():
            d = re.match(r"(\d{2})-(\d{2})-(\d{4})", text)
            rows.append({"date": f"{d.group(3)}-{d.group(2)}-{d.group(1)}" if d else None, "text": text, "links": links})
    return rows


def verdict(text: str) -> str | None:
    t = text.lower()
    if re.search(r"\bnegativ\b|-negativ|respingere", t):
        return "negativ"
    if re.search(r"\bfavorabil\b|-favorabil", t):
        return "favorabil"
    return None


def opinions(rows: list[dict]) -> tuple[list[dict], dict, list[dict]]:
    """(named opinions, committee counts, contra documents to read)."""
    named: dict[str, dict] = {}
    committees = {"favorabil": 0, "negativ": 0}
    contra: list[dict] = []
    for r in rows:
        t = r["text"]
        if not re.search(r"aviz|raport|punct(ul)? de vedere|opinia", t, flags=re.I):
            continue
        v = verdict(t)
        organ = next((name for name, rx in ORGANS if re.search(rx, t)), None)
        if organ:
            # one entry per organ; a later opinion (second chamber) replaces the first
            named[organ] = {"organ": organ, "verdict": v or "opinie"}
            if v == "negativ" or (v is None and organ in ("Consiliul Fiscal", "Guvernul")):
                label = "punctul de vedere al Guvernului" if organ == "Guvernul" else f"avizul {GENITIVE[organ]}"
                contra += [{"label": label, "url": u} for u in r["links"][:1]]
        elif re.search(r"Comisi", t):
            if v in committees:
                committees[v] += 1
            if v == "negativ":
                kind = "raportul" if "raport" in t.lower() else "avizul"
                cm = re.search(r"Comisia ([^0-9]+?) (?:transmite|depune|primire)", t) or re.search(r"Comisia ([^,;]+)", t)
                who = f"Comisiei {cm.group(1).strip()}" if cm else "unei comisii"
                contra += [{"label": f"{kind} {who}", "url": u} for u in r["links"][:1]]
    # named negative opinions first, then committees; dedupe by url
    seen, ordered = set(), []
    for c in sorted(contra, key=lambda c: 0 if "Comisi" not in c["label"] else 1):
        if c["url"] not in seen:
            seen.add(c["url"])
            ordered.append(c)
    return list(named.values()), committees, ordered[:MAX_CONTRA_DOCS]


# ── votes, from our DB ──────────────────────────────────────────────────────
def votes(U: str, H: dict, law_id: str) -> list[dict]:
    st = requests.get(f"{U}/rest/v1/law_status", headers=H, timeout=30,
                      params={"select": "senate_vote_id,camera_vote_id", "law_id": f"eq.{law_id}"}).json()
    out = []
    for key, name in (("senate_vote_id", "Senat"), ("camera_vote_id", "Camera Deputaților")):
        vid = st[0].get(key) if st else None
        if not vid:
            continue
        v = requests.get(f"{U}/rest/v1/votes", headers=H, timeout=30, params={
            "select": "for_count,against_count,abstention_count", "id": f"eq.{vid}"}).json()[0]
        br = requests.get(f"{U}/rest/v1/party_vote_breakdown", headers=H, timeout=30, params={
            "select": "party_abbr,vote_choice,count", "vote_id": f"eq.{vid}"}).json()
        by: dict[str, dict] = {}
        for b in br:
            by.setdefault(b["party_abbr"], {})[b["vote_choice"]] = b["count"]
        # a party "voted against" when against is its largest expressed choice
        against = sorted(p for p, c in by.items()
                         if c.get("against", 0) > 0 and c.get("against", 0) >= max(c.get("for", 0), c.get("abstention", 0)))
        out.append({"camera": name, "pentru": v["for_count"], "impotriva": v["against_count"],
                    "abtineri": v["abstention_count"], "partide_contra": against})
    return out


# ── the request ─────────────────────────────────────────────────────────────
def _doc(label: str, pdf: bytes) -> list[dict]:
    return [{"type": "text", "text": label},
            {"type": "document", "source": {"type": "base64", "media_type": "application/pdf",
                                            "data": base64.standard_b64encode(pdf).decode()}}]


def _trim(pdf: bytes | None, pages: int) -> bytes | None:
    if not pdf:
        return None
    if g.pdf_pages(pdf) > pages:
        pdf = first_pages(pdf, pages)
    return pdf if len(pdf) <= MAX_DOC_BYTES else None


def build(code: str, title: str, named: list[dict], contra_docs: list[dict]) -> tuple[dict, list[str]] | None:
    form, text = None, None
    for suffix, name in TEXT_FORMS:
        text = g.fetch_pdf(senat_pdf(code, suffix))
        if text:
            form = name
            break
    text = _trim(text, 25)
    if not text:
        log.warning("%s: no law text on senat.ro — skipped", code)
        return None
    content = _doc(f"Documentul [1] — textul legii ({TEXT_LABEL[form]}):", text)
    sources = [TEXT_LABEL[form]]
    labels = []
    em = _trim(g.fetch_pdf(g.em_url_for(code)), 15)
    if em:
        content += _doc("Documentul [2] — expunerea de motive (scrisă de inițiatori):", em)
        sources.append("expunerea de motive")
        labels.append("[2] expunerea de motive")
    n = len(labels) + 2
    for c in contra_docs:
        pdf = _trim(g.fetch_pdf(c["url"]), 8)
        if not pdf:
            continue
        content += _doc(f"Documentul [{n}] — {c['label']} (NEGATIV):", pdf)
        sources.append(c["label"])
        labels.append(f"[{n}] {c['label']} (negativ)")
        n += 1
    av = "; ".join(f"{a['organ']}: {a['verdict']}" for a in named) or "niciunul pe fișa Senatului"
    prompt = PROMPT.format(form=TEXT_LABEL[form],
                           docs=("Plus: " + ", ".join(labels) + ".") if labels else "Nu ai alte documente.",
                           title=title, avize=f"Avizele de pe fișa legii (doar ca informație): {av}.")
    content.append({"type": "text", "text": prompt})
    params = {"model": MODEL, "max_tokens": 4000,
              "output_config": {"effort": "medium", "format": {"type": "json_schema", "schema": SCHEMA}},
              "messages": [{"role": "user", "content": content}]}
    return params, sources


ATTRIB_PRO = ("Inițiatorii", "Legea urmărește")


def procon(client, U: str, H: dict, law: dict) -> dict | None:
    rows = fisa_rows(law["code"])
    named, committees, contra_docs = opinions(rows)
    built = build(law["code"], law["title"], named, contra_docs)
    if not built:
        return None
    params, sources = built
    r = client.beta.messages.create(**params, betas=["server-side-fallback-2026-07-01"], fallbacks="default")
    if r.stop_reason == "refusal":
        log.warning("%s: refused", law["code"])
        return None
    data = json.loads(next(b.text for b in r.content if b.type == "text"))
    for k in ("titlu", "ce_face", "pentru", "contra", "contra_sursa", "pe_cine"):
        data[k] = _plain(data.get(k))
    data["titlu"] = (data["titlu"] or "").rstrip(".")
    if ":" in data["titlu"] or len(data["titlu"]) > 70:
        log.warning("%s: off-spec title (%r) — skipped", law["code"], data["titlu"])
        return None
    # guards: the sponsors' side must be attributed; an objection needs a negative document behind it
    if not (data["pentru"] or "").startswith(ATTRIB_PRO):
        log.warning("%s: «pentru» not attributed (%r) — skipped", law["code"], (data["pentru"] or "")[:60])
        return None
    if data["contra"] and not contra_docs:
        log.warning("%s: model wrote an objection with no negative document — dropped", law["code"])
        data["contra"] = data["contra_sursa"] = None
    data.update({"avize": named, "comisii": committees, "voturi": votes(U, H, law["id"]),
                 "surse": sources, "model": MODEL, "at": dt.datetime.now(dt.timezone.utc).isoformat()})
    return data


def scope(U: str, H: dict, days: int, limit: int, force: bool) -> list[dict]:
    """Laws whose decisive (second-chamber) final vote is recent: what gets posted."""
    since = (dt.date.today() - dt.timedelta(days=days)).isoformat()
    vs = requests.get(f"{U}/rest/v1/votes", headers=H, timeout=30, params={
        "select": "law_id", "vote_type": "eq.vot final", "law_id": "not.is.null",
        "vote_date": f"gte.{since}", "limit": "1000"}).json()
    ids = sorted({v["law_id"] for v in vs})
    st = []
    for i in range(0, len(ids), 80):
        st += requests.get(f"{U}/rest/v1/law_status", headers=H, timeout=30, params={
            "select": "law_id,senate_outcome,camera_outcome", "law_id": f"in.({','.join(ids[i:i + 80])})"}).json()
    done = [s["law_id"] for s in st if s.get("senate_outcome") and s.get("camera_outcome")]
    laws = []
    for i in range(0, len(done), 80):
        laws += requests.get(f"{U}/rest/v1/laws", headers=H, timeout=30, params={
            "select": "id,code,title,interest_score", "id": f"in.({','.join(done[i:i + 80])})",
            "code": "like.L*", **({} if force else {"pro_contra": "is.null"})}).json()
    laws.sort(key=lambda l: -(l.get("interest_score") or 0))
    return laws[:limit]


def main() -> None:
    load_dotenv(override=True)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    for noisy in ("httpx", "httpcore", "anthropic"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--code", action="append", help="only these law codes (repeatable)")
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--limit", type=int, default=15)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--out", help="also append every result to this .jsonl")
    args = ap.parse_args()

    import anthropic
    client = anthropic.Anthropic(timeout=300)
    U, K = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_KEY"]
    H = {"apikey": K, "Authorization": f"Bearer {K}"}
    if args.code:
        laws = requests.get(f"{U}/rest/v1/laws", headers=H, timeout=30, params={
            "select": "id,code,title", "code": f"in.({','.join(args.code)})"}).json()
    else:
        laws = scope(U, H, args.days, args.limit, args.force)
    log.info("%d law(s) for pro/contra with %s", len(laws), MODEL)
    ok = 0
    for law in laws:
        try:
            res = procon(client, U, H, law)
        except Exception as e:  # one bad law must not stop the run
            log.warning("%s: %s: %s", law["code"], type(e).__name__, str(e)[:200])
            continue
        if not res:
            continue
        if args.out:
            with open(args.out, "a", encoding="utf-8") as f:
                f.write(json.dumps({"code": law["code"], **res}, ensure_ascii=False) + "\n")
        if not args.dry_run:
            requests.patch(f"{U}/rest/v1/laws", params={"id": f"eq.{law['id']}"}, json={"pro_contra": res},
                           headers={**H, "Prefer": "return=minimal"}, timeout=30).raise_for_status()
        ok += 1
        log.info("%s → %s | contra: %s", law["code"], res["titlu"], (res["contra_sursa"] or "—"))
    log.info("pro/contra written for %d/%d", ok, len(laws))


if __name__ == "__main__":
    sys.exit(main())
