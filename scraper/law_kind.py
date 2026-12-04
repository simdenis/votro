"""laws.law_kind (migration 063): «Caracterul legii: Ordinară / Organică» from the
senat.ro fișă. The vote slides use it for the adoption threshold: ordinary law =
majority of those present, organic law = majority of all members.

Usage: python law_kind.py [--limit N] [--code L496/2026] [--dry-run]
Default: L-coded laws without a kind, newest first. Polite: ~1 request/s.
Env: SUPABASE_URL, SUPABASE_KEY.
"""
from __future__ import annotations

import argparse
import html
import logging
import os
import re
import sys
import time

import requests
from dotenv import load_dotenv

log = logging.getLogger("law-kind")
FISA = "https://www.senat.ro/legis/lista.aspx"
CODE = re.compile(r"^L(\d+)/(\d{4})$")
KIND = re.compile(r"Caracterul legii:\s*(Ordinar|Organic)", re.I)


def kind_of(code: str) -> str | None:
    m = CODE.match(code)
    if not m:
        return None
    for attempt in range(3):
        try:
            r = requests.get(FISA, params={"nr_cls": f"L{int(m.group(1))}", "an_cls": m.group(2)}, timeout=40)
            text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", r.text)))
            k = KIND.search(text)
            if k:
                return "organica" if k.group(1).lower().startswith("organic") else "ordinara"
            if "Caracterul legii" in text:  # field present but empty: nothing to read
                return None
        except requests.RequestException:
            pass
        time.sleep(3 * (attempt + 1))
    return None


def main() -> None:
    load_dotenv(override=True)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--limit", type=int, default=60)
    ap.add_argument("--code", action="append")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    U, K = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_KEY"]
    H = {"apikey": K, "Authorization": f"Bearer {K}"}
    q = {"select": "id,code", "code": "like.L*", "order": "scraped_at.desc.nullslast", "limit": str(args.limit)}
    if args.code:
        q["code"] = f"in.({','.join(args.code)})"
    else:
        q["law_kind"] = "is.null"
    r = requests.get(f"{U}/rest/v1/laws", params=q, headers=H, timeout=30)
    if r.status_code == 400 and "law_kind" in r.text:
        sys.exit("laws.law_kind is missing — run migration 063 first")
    r.raise_for_status()
    laws = r.json()
    done = 0
    for law in laws:
        k = kind_of(law["code"])
        if k:
            if not args.dry_run:
                requests.patch(f"{U}/rest/v1/laws", params={"id": f"eq.{law['id']}"}, json={"law_kind": k},
                               headers={**H, "Prefer": "return=minimal"}, timeout=30).raise_for_status()
            done += 1
        log.info("%s → %s", law["code"], k or "—")
        time.sleep(1)
    log.info("law_kind set for %d/%d", done, len(laws))


if __name__ == "__main__":
    main()
