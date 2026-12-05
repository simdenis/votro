"""Mark active mandates + electoral county for both chambers.

The politicians table keeps everyone who ever voted this legislature, so seat
counts drift upward as members are replaced. This scraper reads the official
member lists and marks who currently holds a mandate:

    Senate: https://www.senat.ro/FisaSenatori.aspx          (+ FisaSenator.aspx profile)
    Camera: cdep.ro /ords/pls/parlam/structura2015.de       (+ structura2015.mp profile)

cdep.ro drops non-EU IPs — run on the EU VPS (part of run_daily.sh).

Matching is by normalized name tokens (unaccented, case/hyphen-insensitive,
order-independent), since we store no external member ids. A chamber is only
updated when the roster parse looks sane (enough members found), so a source
hiccup can never mass-deactivate a chamber.

Usage:
    python roster_scraper.py                # both chambers
    python roster_scraper.py --chamber senate|deputies
    python roster_scraper.py --dry-run      # report matches, write nothing
"""
from __future__ import annotations

import argparse
import datetime
import logging
import re
import sys
import time
import unicodedata
from dataclasses import dataclass, field
from typing import Optional

import requests
from dotenv import load_dotenv

from name_utils import party_override, titlecase_name

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("roster")

UA = {"User-Agent": "Mozilla/5.0 (compatible; VotRO/1.0; +https://vot-romania.vercel.app)"}
_TIMEOUT = 30
_DELAY = 0.6  # politeness between profile fetches

SENATE_LIST = "https://www.senat.ro/FisaSenatori.aspx"
SENATE_PROFILE = "https://www.senat.ro/FisaSenator.aspx?ParlamentarID={pid}"
CAMERA_LIST = "https://www.cdep.ro/ords/pls/parlam/structura2015.de?leg=2024&idl=1"
CAMERA_PROFILE = "https://www.cdep.ro/ords/pls/parlam/structura2015.mp?idm={idm}&cam=2&leg=2024"

# Sanity floors: never mass-deactivate a chamber on a broken parse.
MIN_ROSTER = {"senate": 100, "deputies": 250}

# Canonical county names — sources disagree on diacritics/case
# (senat.ro "Cluj", cdep.ro "SUCEAVA"), so both map through unaccented keys.
_COUNTIES = [
    "Alba", "Arad", "Argeș", "Bacău", "Bihor", "Bistrița-Năsăud", "Botoșani",
    "Brașov", "Brăila", "București", "Buzău", "Caraș-Severin", "Călărași",
    "Cluj", "Constanța", "Covasna", "Dâmbovița", "Dolj", "Galați", "Giurgiu",
    "Gorj", "Harghita", "Hunedoara", "Ialomița", "Iași", "Ilfov", "Maramureș",
    "Mehedinți", "Mureș", "Neamț", "Olt", "Prahova", "Satu Mare", "Sălaj",
    "Sibiu", "Suceava", "Teleorman", "Timiș", "Tulcea", "Vaslui", "Vâlcea",
    "Vrancea", "Diaspora",
]


def _unaccent(s: str) -> str:
    # Pre-1993 orthography survives on senat.ro ("Dîmboviţa"): fold î into â
    # first so both spellings land on the same unaccented key.
    s = s.replace("î", "â").replace("Î", "Â")
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


_COUNTY_BY_KEY = {_unaccent(c).lower().replace("-", " "): c for c in _COUNTIES}
_COUNTY_BY_KEY["strainatate"] = "Diaspora"  # cdep's label for the diaspora constituency


def canonical_county(raw: str) -> Optional[str]:
    key = re.sub(r"\s+", " ", _unaccent(raw).lower().replace("-", " ")).strip()
    return _COUNTY_BY_KEY.get(key)


def name_key(*parts: str) -> frozenset[str]:
    """Order/case/diacritic/hyphen-insensitive token set for a person's name."""
    tokens: list[str] = []
    for p in parts:
        p = _unaccent(p or "").lower()
        tokens += [t for t in re.split(r"[\s\-]+", p) if t]
    return frozenset(tokens)


@dataclass
class Member:
    display: str
    profile_url: str
    county: Optional[str] = None
    key: frozenset = field(default_factory=frozenset)
    dated: bool = False           # camera list: date in the from/until column
    group: Optional[str] = None   # camera list: parliamentary-group label
    # The chamber's own stable id (cdep idm / senat ParlamentarID). Survives a
    # name change, which the name key does not — see migration 044.
    ext_id: Optional[str] = None


# ── Source parsing ────────────────────────────────────────────────────────────
def fetch(url: str, tries: int = 5) -> str:
    # senat.ro intermittently serves empty/near-empty pages or times out, cdep.ro
    # answers 503 for a few minutes at a time; retry with a patient backoff
    # (5·10·15·20 s) — three quick tries lost the roster step twice in Sept 2026.
    last: Exception | None = None
    for attempt in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=_TIMEOUT)
            r.raise_for_status()
            if len(r.text) > 5000:
                return r.text
            last = RuntimeError(f"suspiciously small response ({len(r.text)}B)")
        except requests.RequestException as e:
            last = e
        time.sleep(5 * (attempt + 1))
    raise last if isinstance(last, requests.RequestException) else requests.RequestException(str(last))


# Sources disagree on everything after "nr.N" — senat.ro: "nr.13 Cluj în data
# de...", cdep.ro: "nr.8 BRAŞOV data validării..." (cedilla diacritics). So:
# take the words after the number and validate progressively against the
# canonical county list (whose keys are unaccented) instead of pattern-guessing.
_AFTER_NR = re.compile(r"circumscrip\w+\s+electoral\w+\s+nr\.?\s*(\d+)\s+(.{3,60})", re.IGNORECASE)


# National-minorities deputies have no constituency at all — cdep says
# "ales la nivel national" ("aleasa" for women) instead of a circumscripție line.
_NATIONAL = re.compile(r"alea?s\w*\s+la\s+nivel\s+nation", re.IGNORECASE)


def extract_county(html: str) -> Optional[str]:
    text = re.sub(r"<[^>]+>", " ", html)
    text = re.sub(r"\s+", " ", text)
    if _NATIONAL.search(_unaccent(text)):
        return "Minorități"
    for m in _AFTER_NR.finditer(text):
        # nr.43 is the diaspora constituency; both chambers label it with a
        # sentence ("...pentru românii cu domiciliul în afara țării"), not a
        # county name, so match it by number.
        if m.group(1) == "43":
            return "Diaspora"
        words = m.group(2).split()
        for n in (3, 2, 1):  # longest match first ("Satu Mare" before "Satu")
            county = canonical_county(" ".join(words[:n]))
            if county:
                return county
    return None


def senate_roster() -> list[Member]:
    html = fetch(SENATE_LIST)
    seen: dict[str, Member] = {}
    # NB: senat.ro uses single-quoted hrefs here
    for m in re.finditer(r'href=[\'"][^\'"]*FisaSenator\.aspx\?ParlamentarID=([0-9a-fA-F-]{36})[\'"][^>]*>([^<]+)<', html):
        pid, name = m.group(1), re.sub(r"\s+", " ", m.group(2)).strip()
        if pid not in seen and name:
            seen[pid] = Member(display=name, profile_url=SENATE_PROFILE.format(pid=pid),
                               key=name_key(name), ext_id=pid)
    return list(seen.values())


# Full table row: name link, circumscripție cell, group cell, from/until date
# cell. The date column is ambiguous (entered-late replacements AND early-ended
# mandates both show a date) — run_chamber resolves dated rows via the profile.
_CAMERA_ROW = re.compile(
    r'structura2015\.mp\?idm=(\d+)[^"]*"[^>]*>([^<]+)</a></b></td>\s*'
    r"<td[^>]*>.*?</td>\s*"
    r"<td>\s*<a[^>]*structura2015\.gp\?idg=\d+[^>]*>(.*?)</a>\s*</td>\s*"
    r"<td nowrap>([^<]*)</td>",
    re.DOTALL,
)


def camera_roster() -> list[Member]:
    html = fetch(CAMERA_LIST)
    seen: dict[str, Member] = {}
    for m in _CAMERA_ROW.finditer(html):
        idm, name = m.group(1), re.sub(r"\s+", " ", m.group(2)).strip()
        group = re.sub(r"<br\s*/?>|\s+", " ", m.group(3)).strip() or None
        if idm not in seen and name and not name.isdigit():
            seen[idm] = Member(display=name, profile_url=CAMERA_PROFILE.format(idm=idm),
                               key=name_key(name), dated=bool(m.group(4).strip()), group=group,
                               ext_id=idm)
    return list(seen.values())


_ENDED = re.compile(r"data încetării mandatului", re.IGNORECASE)

# "data încetării mandatului: 31 decembrie 2024 - demisie - HCD nr.2/2025"
# The reason sits between the dashes; the trailing act reference is dropped.
_ENDED_DETAIL = re.compile(
    r"data\s+încetării\s+mandatului:\s*(\d{1,2})\s+(\w+)\s+(\d{4})"
    r"(?:\s*-\s*([^-]{1,40}?)\s*-)?",
    re.IGNORECASE,
)

# "înlocuit de: Sorin Năcuţă n. 17 dec. 1990 Formaţiunea…" — the name runs
# until the successor's birth line ("n. "), a year range (the deceased's
# "1966-2026" can follow directly), or the next section heading. Absent on
# national-minority seats (the organisation fills them, no list successor).
_REPLACED_BY = re.compile(
    r"înlocuit[ăa]?\s+de:\s*(.{3,60}?)\s+(?:n\.\s|\d{4}\s*-\s*\d{4}|Forma[țţt]iunea|Organiza[țţt]ia)",
    re.IGNORECASE,
)


def mandate_ended(profile_html: str) -> bool:
    return bool(_ENDED.search(profile_html))


def extract_mandate_end(html: str) -> tuple[Optional[str], Optional[str], Optional[str]]:
    """(iso_date, reason, replaced_by) from the profile; Nones if unparseable."""
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
    m = _ENDED_DETAIL.search(text)
    if not m:
        return None, None, None
    month = _RO_MONTHS.get(m.group(2).lower())
    if not month:
        return None, None, None
    date = f"{m.group(3)}-{month:02d}-{int(m.group(1)):02d}"
    reason = (m.group(4) or "").strip().lower() or None
    r = _REPLACED_BY.search(text)
    replaced_by = r.group(1).strip() if r else None
    return date, reason, replaced_by


# Mandate start, for the presence denominator (migration 021).
# senat.ro: "validat în data de 21.12.2024"; cdep: "data validării: 21 decembrie 2024"
_RO_MONTHS = {"ianuarie": 1, "februarie": 2, "martie": 3, "aprilie": 4, "mai": 5, "iunie": 6,
              "iulie": 7, "august": 8, "septembrie": 9, "octombrie": 10, "noiembrie": 11, "decembrie": 12}
_VALIDATED_NUM = re.compile(r"validat[ăa]?\s+în\s+data\s+de\s+(\d{1,2})\.(\d{1,2})\.(\d{4})", re.IGNORECASE)
_VALIDATED_TXT = re.compile(r"data\s+validării:\s*(\d{1,2})\s+(\w+)\s+(\d{4})", re.IGNORECASE)


def extract_mandate_start(html: str) -> Optional[str]:
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
    m = _VALIDATED_NUM.search(text)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    m = _VALIDATED_TXT.search(text)
    if m and _unaccent(m.group(2)).lower() in {_unaccent(k) for k in _RO_MONTHS}:
        month = _RO_MONTHS[next(k for k in _RO_MONTHS if _unaccent(k) == _unaccent(m.group(2)).lower())]
        return f"{m.group(3)}-{month:02d}-{int(m.group(1)):02d}"
    return None


# Group label (cdep list / senat profile) → our party abbreviation. Mirrors the
# vote-page mapping in camera_scraper/senat_scraper.
_GROUP_TO_ABBR = [
    ("social democrat", "PSD"), ("psd", "PSD"),
    ("national liberal", "PNL"), ("pnl", "PNL"),
    ("salvati romania", "USR"), ("usr", "USR"),
    ("aur", "AUR"),
    ("maghiare", "UDMR"), ("udmr", "UDMR"),
    ("minoritat", "MIN"),
    ("pace", "PACE"),
    ("sos", "SOSRO"),
    ("uniti pentru romania", "POT"), ("upr", "POT"), ("pot", "POT"),
    ("neafiliat", "IND"),
]


def split_display(chamber: str, display: str) -> Optional[tuple[str, str]]:
    """(surname, first names) from a roster display name, per chamber convention.

    Shared by the insert path and the rename path so a member who changes their
    name is stored exactly as they would have been if inserted today.
    """
    parts = display.split()
    if len(parts) < 2:
        return None
    if chamber == "senate":
        # senat.ro displays "SURNAME First-Names"; the ALL-CAPS run IS the
        # surname signal — detect it, THEN title-case for storage.
        caps = [t for t in parts if t == t.upper()]
        return titlecase_name(" ".join(caps) or parts[-1]), " ".join(t for t in parts if t not in caps) or parts[0]
    # cdep is already Title Case and puts the surname first.
    return parts[0], " ".join(parts[1:])


def group_to_abbr(label: Optional[str]) -> Optional[str]:
    if not label:
        return None
    key = _unaccent(label).lower()
    return next((abbr for frag, abbr in _GROUP_TO_ABBR if frag in key), None)


# ── DB ───────────────────────────────────────────────────────────────────────
class Roster:
    def __init__(self, url: str, key: str, dry_run: bool = False) -> None:
        from supabase import create_client

        self.db = create_client(url, key)
        self.dry_run = dry_run

    def politicians(self, chamber: str) -> list[dict]:
        rows, start = [], 0
        while True:
            page = (
                self.db.table("politicians")
                .select("id, name, first_name, active, county, mandate_start, mandate_end, replaced_by, party_id, ext_id")
                .eq("chamber", chamber)
                .range(start, start + 999)
                .execute()
                .data
            )
            rows += page
            if len(page) < 1000:
                return rows
            start += 1000

    def _party_id(self, abbr: Optional[str]) -> Optional[str]:
        if not abbr:
            return None
        if not hasattr(self, "_parties"):
            rows = self.db.table("parties").select("id, abbreviation").execute().data
            self._parties = {r["abbreviation"]: r["id"] for r in rows}
        return self._parties.get(abbr)

    def _insert_member(self, chamber: str, mem: Member) -> Optional[dict]:
        """Insert a roster member who never voted (ministers, mostly)."""
        split = split_display(chamber, mem.display)
        if split is None:
            log.warning("cannot split name %r — not inserting", mem.display)
            return None
        name, first = split
        label = mem.group
        if chamber == "senate" and not label:
            # The senate list carries no group column — the profile page does.
            try:
                text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", fetch(mem.profile_url)))
                m = re.search(r"Grupul parlamentar:\s*(.{3,100})", text)
                label = m.group(1) if m else None
            except requests.RequestException:
                label = None
            time.sleep(_DELAY)
        abbr = group_to_abbr(label)
        payload = {"name": name, "first_name": first, "chamber": chamber,
                   "active": True, "party_id": self._party_id(abbr),
                   "ext_id": mem.ext_id}
        try:
            row = self.db.table("politicians").insert(payload).execute().data[0]
        except Exception as e:  # UNIQUE(name, first_name) collisions etc.
            log.warning("insert failed for %s: %s", mem.display, e)
            return None
        log.info("%s: inserted %s (%s) — holds a mandate, never voted", chamber, mem.display, abbr or "no party")
        row.setdefault("county", None)
        row["active"] = True
        return row

    _SWITCH_MIN_GAP_DAYS = 14

    def _record_switch(self, p: dict, new_party_id: str, new_abbr: Optional[str]) -> bool:
        """Write a roster-observed party change into politician_party_history
        (close the open segment, open a new one dated today) — the traseiști
        page and the switch cards read that table, not politicians.party_id.
        Same close-and-insert as the vote scrapers. Guard: skip when the latest
        observation is younger than 14 days — the vote pages are the finer
        source for people who vote, and this keeps the two sources from
        flip-flopping the same member day after day. Returns False when skipped."""
        today = datetime.date.today()
        last = (self.db.table("politician_party_history").select("from_date, party_id")
                .eq("politician_id", p["id"]).order("from_date", desc=True).limit(1).execute().data)
        if last:
            if last[0]["party_id"] == new_party_id:
                return True  # history already knows; only politicians.party_id lagged
            age = (today - datetime.date.fromisoformat(last[0]["from_date"])).days
            if age < self._SWITCH_MIN_GAP_DAYS:
                log.info("%s %s: roster says %s but last observation is %d day(s) old — waiting for the votes",
                         p["first_name"], p["name"], new_abbr, age)
                return False
        self.db.table("politician_party_history").update(
            {"to_date": (today - datetime.timedelta(days=1)).isoformat()}
        ).eq("politician_id", p["id"]).is_("to_date", "null").execute()
        self.db.table("politician_party_history").insert(
            {"politician_id": p["id"], "party_id": new_party_id, "from_date": today.isoformat()}
        ).execute()
        log.info("%s %s: party switch recorded from the roster → %s (from %s)", p["first_name"], p["name"], new_abbr, today)
        return True

    def run_chamber(self, chamber: str) -> bool:
        roster = senate_roster() if chamber == "senate" else camera_roster()
        if len(roster) < MIN_ROSTER[chamber]:
            log.error("%s roster parse looks broken (%d members) — no changes made", chamber, len(roster))
            return False

        # The cdep list keeps ended mandates (with a date in the from/until
        # column) next to their replacements. Dated rows are ambiguous — only
        # the profile says "data încetării mandatului" — so resolve those few.
        current: list[Member] = []
        # (member, end_date, reason, replaced_by, start_date)
        ended: list[tuple[Member, Optional[str], Optional[str], Optional[str], Optional[str]]] = []
        for mem in roster:
            if mem.dated:
                try:
                    html = fetch(mem.profile_url)
                    if mandate_ended(html):
                        end_date, reason, replaced_by = extract_mandate_end(html)
                        log.info("%s: mandate ended — %s (%s, %s, înlocuit de %s)", chamber,
                                 mem.display, end_date or "?", reason or "?", replaced_by or "—")
                        # mandate_start too — the profile pass below only covers
                        # CURRENT members, so ex-members kept NULL forever and
                        # their presence denominator started at the legislature.
                        ended.append((mem, end_date, reason, replaced_by, extract_mandate_start(html)))
                        time.sleep(_DELAY)
                        continue
                except requests.RequestException as e:
                    log.warning("profile fetch failed for %s (%s) — treating as current", mem.display, e)
                time.sleep(_DELAY)
            current.append(mem)
        roster = current
        log.info("%s roster: %d current members", chamber, len(roster))

        pols = self.politicians(chamber)
        by_key: dict[frozenset, list[dict]] = {}
        for p in pols:
            by_key.setdefault(name_key(p["name"], p["first_name"]), []).append(p)

        by_ext = {p["ext_id"]: p for p in pols if p.get("ext_id")}

        matched: dict[str, Member] = {}  # politician id -> roster member
        ext_matched: set[str] = set()    # matched by stable id, so a rename is safe to apply
        unmatched_roster: list[Member] = []
        for mem in roster:
            # Stable roster id first (migration 044): it is the only key that
            # survives a name change. Without it a member who marries is a
            # stranger to the name matcher — the roster entry gets inserted as a
            # new politician and the old row, matching nothing, gets deactivated
            # with every vote they ever cast still attached to it.
            hit = by_ext.get(mem.ext_id) if mem.ext_id else None
            if hit is not None:
                matched[hit["id"]] = mem
                ext_matched.add(hit["id"])
                continue
            hits = by_key.get(mem.key, [])
            if len(hits) > 1:
                # Token sets collide for permuted names (Stoica Alin-Bogdan vs
                # Stoica Bogdan-Alin — two real deputies). Both sources put the
                # surname first, so exact order disambiguates.
                want = _unaccent(mem.display).lower().replace("-", " ")
                exact = [p for p in hits
                         if _unaccent(f"{p['name']} {p['first_name']}").lower().replace("-", " ") == want]
                hits = exact if len(exact) == 1 else hits
            if len(hits) == 1:
                matched[hits[0]["id"]] = mem
            elif len(hits) > 1:
                log.warning("ambiguous name %r matches %d rows — skipped", mem.display, len(hits))
            else:
                unmatched_roster.append(mem)

        log.info(
            "%s: %d matched, %d roster names with no DB row (never voted yet), %d DB rows to deactivate",
            chamber, len(matched), len(unmatched_roster), len(pols) - len(matched),
        )

        # Members who hold a mandate but never voted (ministers, mostly) have no
        # DB row — insert them so seat counts and county pages are complete.
        # Cap guards against a parse anomaly mass-inserting garbage.
        if len(unmatched_roster) > 10:
            log.error("%s: %d unmatched roster names — parse anomaly? skipping inserts", chamber, len(unmatched_roster))
        elif unmatched_roster and not self.dry_run:
            for mem in unmatched_roster:
                row = self._insert_member(chamber, mem)
                if row:
                    pols.append(row)
                    matched[row["id"]] = mem

        # Profile pass: county + mandate_start, only where missing (incremental).
        by_id = {p["id"]: p for p in pols}
        need_profile = [pid for pid in matched
                        if not by_id[pid]["county"] or not by_id[pid].get("mandate_start")]
        log.info("%s: fetching %d profiles (county/mandate_start)", chamber, len(need_profile))
        counties: dict[str, str] = {}
        starts: dict[str, str] = {}
        for pid in need_profile:
            mem = matched[pid]
            try:
                html = fetch(mem.profile_url)
            except requests.RequestException as e:
                log.warning("profile fetch failed for %s: %s", mem.display, e)
                time.sleep(_DELAY)
                continue
            if not by_id[pid]["county"]:
                county = extract_county(html)
                if county:
                    counties[pid] = county
                else:
                    log.warning("no county parsed for %s", mem.display)
            if not by_id[pid].get("mandate_start"):
                start = extract_mandate_start(html)
                if start:
                    starts[pid] = start
                else:
                    log.warning("no mandate_start parsed for %s", mem.display)
            time.sleep(_DELAY)

        # Senate group labels: the list page has none, only the profile does
        # («Grupul parlamentar: Grupul parlamentar PACE – Întâi România»). One
        # fetch per current senator per run (~134 × 0.6 s). Without this a
        # senator who moves groups and then stops voting is invisible: Ionel
        # Carp joined PACE on 2026-09-01, cast no vote in September, and the DB
        # still said PSD four weeks later (party is otherwise reconstructed
        # from the last vote cast).
        senate_groups: dict[str, str] = {}
        if chamber == "senate":
            # Two passes: senat.ro drops ~5–8 of 134 profiles per run even after
            # fetch()'s own retries (timeouts, near-empty pages). A second sweep
            # over just the failures, a minute later, usually gets them all.
            todo = list(matched.items())
            for attempt in (1, 2):
                failed: list[tuple[str, Member]] = []
                for pid, mem in todo:
                    try:
                        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", fetch(mem.profile_url)))
                    except requests.RequestException as e:
                        log.warning("profile fetch failed for %s (pass %d): %s", mem.display, attempt, e)
                        failed.append((pid, mem))
                        time.sleep(_DELAY)
                        continue
                    m = re.search(r"Grupul parlamentar:\s*(.{3,100})", text)
                    if m:
                        senate_groups[pid] = m.group(1)
                    elif re.search(r"Forma[tţț]iunea politic", text):
                        # A fully loaded profile with no group line = unaffiliated.
                        # Without this a senator whose group dissolved (PACE,
                        # Oct 2026: Peia) kept the dead group forever. The
                        # «Formaţiunea politică» marker guards against reading a
                        # half-loaded page as «no group».
                        senate_groups[pid] = "neafiliat"
                    time.sleep(_DELAY)
                if not failed:
                    break
                todo = failed
                if attempt == 1:
                    log.info("senate: %d profile(s) failed — retrying them in 60 s", len(failed))
                    time.sleep(60)
            log.info("senate: group label read for %d/%d current senators", len(senate_groups), len(matched))

        if self.dry_run:
            for p in pols:
                mem = matched.get(p["id"])
                if not mem:
                    continue
                label = mem.group if chamber == "deputies" else senate_groups.get(p["id"])
                abbr = party_override(p["name"], p["first_name"]) or group_to_abbr(label)
                new_pid = self._party_id(abbr)
                if new_pid and new_pid != p.get("party_id"):
                    log.info("DRY RUN: %s %s would move to %s (roster group %r)", p["first_name"], p["name"], abbr, label)
            log.info("DRY RUN — no writes")
            return True

        active_ids = set(matched)
        party_changes = 0
        renames = 0
        backfilled = 0
        for p in pols:
            should_be_active = p["id"] in active_ids
            new_county = counties.get(p["id"])
            new_start = starts.get(p["id"])
            mem_here = matched.get(p["id"])
            # Backfill the stable id on rows matched by name, so the NEXT rename
            # is handled by id instead of creating a duplicate.
            new_ext = mem_here.ext_id if mem_here and not p.get("ext_id") else None
            # Only rows matched by stable id may be renamed. A name-key match
            # already agrees on the tokens, and rewriting those would churn the
            # stored order for permuted names (the two Stoicas) for no reason.
            new_name: Optional[tuple[str, str]] = None
            if (mem_here and p["id"] in ext_matched
                    and name_key(p["name"], p["first_name"]) != mem_here.key):
                new_name = split_display(chamber, mem_here.display)
            # The official roster group is authoritative for CURRENT affiliation:
            # it reflects a move (e.g. going independent) the moment it happens,
            # unlike party reconstructed from the member's last vote. The Senate
            # list carries no group label (group_to_abbr → None), so party_id is
            # left untouched there and stays vote-reconstructed.
            mem = matched.get(p["id"])
            # A pinned member keeps their pinned party. Without this the roster
            # group (authoritative for everyone else) overwrites the pin on every
            # full run, while camera_scraper writes it back on the next vote —
            # the label then flip-flops with whichever scraper ran last.
            pinned = party_override(p["name"], p["first_name"])
            label = (mem.group if chamber == "deputies" else senate_groups.get(p["id"])) if mem else None
            new_abbr = pinned or group_to_abbr(label)
            new_party_id = self._party_id(new_abbr) if mem else None
            party_changed = bool(new_party_id) and new_party_id != p.get("party_id")
            if party_changed and not self._record_switch(p, new_party_id, new_abbr):
                party_changed = False  # too soon after the last observation — leave it to the votes
            if (p["active"] != should_be_active or new_county or new_start
                    or party_changed or new_ext or new_name):
                update: dict = {"active": should_be_active}
                if new_county:
                    update["county"] = new_county
                if new_start:
                    update["mandate_start"] = new_start
                if party_changed:
                    update["party_id"] = new_party_id
                    party_changes += 1
                if new_ext:
                    update["ext_id"] = new_ext
                    backfilled += 1
                if new_name:
                    log.info("%s: renamed %s %s -> %s %s (ext_id=%s)", chamber,
                             p["first_name"], p["name"], new_name[1], new_name[0], p.get("ext_id"))
                    update["name"], update["first_name"] = new_name
                    renames += 1
                self.db.table("politicians").update(update).eq("id", p["id"]).execute()
        log.info("%s: updates applied (%d counties, %d mandate starts, %d party changes, "
                 "%d ext_ids backfilled, %d renames)",
                 chamber, len(counties), len(starts), party_changes, backfilled, renames)

        # Ended mandates: stamp when and why (migration 051). Runs every day,
        # not just on the active→inactive transition, so members deactivated
        # before the column existed get their dates on the next pass.
        ends_written = 0
        for mem, end_date, reason, replaced_by, start_date in ended:
            if not end_date:
                continue
            hit = by_ext.get(mem.ext_id) if mem.ext_id else None
            if hit is None:
                hits = by_key.get(mem.key, [])
                hit = hits[0] if len(hits) == 1 else None
            if hit is None:
                log.warning("%s: ended mandate %r matches no DB row — skipped", chamber, mem.display)
                continue
            fill_start = start_date if not hit.get("mandate_start") else None
            if (hit.get("mandate_end") == end_date and hit.get("replaced_by") == replaced_by
                    and not fill_start):
                continue
            update = {"mandate_end": end_date, "mandate_end_reason": reason, "replaced_by": replaced_by}
            if fill_start:
                update["mandate_start"] = fill_start
            self.db.table("politicians").update(update).eq("id", hit["id"]).execute()
            ends_written += 1
        if ends_written:
            log.info("%s: %d mandate end date(s) stamped", chamber, ends_written)
        return True


def main() -> None:
    import os

    load_dotenv()
    ap = argparse.ArgumentParser(description="VotRO — active mandates + county roster scraper")
    ap.add_argument("--chamber", choices=["senate", "deputies"], help="only one chamber")
    ap.add_argument("--dry-run", action="store_true", help="report, write nothing")
    args = ap.parse_args()

    url, key = os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_KEY", "")
    if not url or not key:
        sys.exit("ERROR: SUPABASE_URL and SUPABASE_KEY must be set")

    r = Roster(url, key, dry_run=args.dry_run)
    ok = True
    for chamber in [args.chamber] if args.chamber else ["senate", "deputies"]:
        try:
            ok = r.run_chamber(chamber) and ok
        except requests.RequestException as e:
            log.error("%s roster fetch failed: %s", chamber, e)
            ok = False
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
