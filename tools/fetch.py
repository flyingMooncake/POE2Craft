#!/usr/bin/env python3
"""Download POE2Craft's data: mods and bases from poe2db.tw, prices from poe.ninja.

Writes site/data/index.js (bases, pages, prices) and site/data/mods/<page>.js
(one file per poe2db modifier page). Raw downloads are kept in cache/raw/ and
reused for 20 hours, so a rerun only refetches what is stale.

    python3 -I tools/fetch.py                 # everything
    python3 -I tools/fetch.py --prices-only   # just poe.ninja prices
    python3 -I tools/fetch.py --league "Conquerors of Wraeclast" --refresh
"""
import argparse
import gzip
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "cache" / "raw"
OUT = ROOT / "site" / "data"
UA = "poe2craft/1.0 (personal PoE2 crafting helper)"
POE2DB = "https://poe2db.tw/us/"
NINJA = "https://poe.ninja/poe2/api/economy/"
MAX_AGE = 20 * 3600

# poe2db item class pages that list equipment bases.
BASE_CLASSES = [
    "Claws", "Daggers", "Wands", "One_Hand_Swords", "One_Hand_Axes", "One_Hand_Maces",
    "Sceptres", "Spears", "Flails", "Bows", "Staves", "Two_Hand_Swords", "Two_Hand_Axes",
    "Two_Hand_Maces", "Quarterstaves", "Crossbows", "Traps", "Talismans", "Quivers",
    "Tower_Shields", "Targes", "Bucklers", "Crest_Shields", "Foci", "Gloves", "Boots",
    "Body_Armours", "Helmets", "Amulets", "Rings", "Belts", "Life_Flasks", "Mana_Flasks",
    "Charms", "Jewels",
]
# Armour classes whose mod pool depends on the base's defence types.
SPLIT_CLASSES = {"Body_Armours", "Boots", "Gloves", "Helmets"}
GROUPS = [
    ("Jewellery", {"Amulets", "Rings", "Belts"}),
    ("Armour", {"Body_Armours", "Boots", "Gloves", "Helmets"}),
    ("Off-hand", {"Quivers", "Tower_Shields", "Targes", "Bucklers", "Crest_Shields", "Foci"}),
    ("Flasks & charms", {"Life_Flasks", "Mana_Flasks", "Charms"}),
    ("Jewels", {"Ruby", "Emerald", "Sapphire", "Diamond", "Time-Lost_Ruby", "Time-Lost_Emerald",
                "Time-Lost_Sapphire", "Time-Lost_Diamond"}),
]
NINJA_TYPES = ["Currency", "Essences", "Ritual", "Abyss", "Breach", "Forgemarks", "Verisium"]
GEN = {"1": "P", "2": "S"}


def log(msg):
    print(msg, flush=True)


def get(url, name, refresh=False, delay=1.0):
    """GET url, caching the body as cache/raw/<name>."""
    path = RAW / name
    if not refresh and path.exists() and time.time() - path.stat().st_mtime < MAX_AGE:
        return path.read_text(encoding="utf-8")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
            break
        except Exception as ex:  # network hiccup: wait and retry
            if attempt == 2:
                raise
            log(f"  retry {url}: {ex}")
            time.sleep(5 * (attempt + 1))
    text = body.decode("utf-8")
    RAW.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    time.sleep(delay)
    return text


def clean(s):
    """poe2db HTML fragment -> plain text ('—' ranges become '-', <br> becomes newline)."""
    s = re.sub(r"<br\s*/?>", "\n", s or "")
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s).replace("\u2014", "-").replace("\u2013", "-")
    return "\n".join(re.sub(r"[ \t]+", " ", line).strip() for line in s.split("\n")).strip()


def template(text):
    """Stat text with the numbers taken out: groups tiers of the same mod."""
    t = re.sub(r"\(-?[\d.]+-(-?[\d.]+)\)", "#", text)
    return re.sub(r"(?<![A-Za-z])-?\d+(\.\d+)?", "#", t)


def label(page):
    t = page.replace("_", " ")
    for suf, nice in [(" str dex int", " (Str/Dex/Int)"), (" str dex", " (Str/Dex)"),
                      (" str int", " (Str/Int)"), (" dex int", " (Dex/Int)"),
                      (" str", " (Str)"), (" dex", " (Dex)"), (" int", " (Int)")]:
        if t.endswith(suf):
            return t[: -len(suf)] + nice
    return t


def group_of(page):
    base = re.sub(r"_(str|dex|int)(_(dex|int))*$", "", page)
    for g, members in GROUPS:
        if base in members or page in members:
            return g
    return "Weapons"


def mods_view(page_html):
    i = page_html.find("new ModsView(")
    if i < 0:
        return None
    obj, _ = json.JSONDecoder().raw_decode(page_html, i + len("new ModsView("))
    return obj


def parse_mods(view):
    """All mod lists of a ModsView, flattened. Returns (mods, sources)."""
    mods, sources = [], {}
    for src, lst in view.items():
        if not isinstance(lst, list) or not any(isinstance(m, dict) for m in lst):
            continue
        title = view.get("config", {}).get(src, {}).get("title", src)
        sources[src] = clean(title) or src
        for m in lst:
            if not isinstance(m, dict) or "str" not in m:
                continue
            text = clean(m.get("str", ""))
            name_html = m.get("Name") or ""
            ess = None
            if src in ("essence", "perfect_essence"):
                ess = clean(name_html)
                name = ess
            else:
                name = clean(name_html)
            try:
                weight = float(m.get("DropChance") or 0)
            except ValueError:
                weight = 0
            rec = {
                "g": GEN.get(str(m.get("ModGenerationTypeID")), "X"),
                "lv": int(m.get("Level") or 0),
                "w": weight,
                "n": name,
                "f": m.get("ModFamilyList") or [],
                "t": text,
                "k": template(text),
                "tags": re.findall(r'data-tag="([^"]+)"', " ".join(m.get("mod_no") or [])),
                "src": src,
            }
            if ess:
                rec["ess"] = ess
            if src == "desecrated":
                fac = re.search(r"Amanamu|Kurgal|Ulaman", name)
                rec["fac"] = fac.group(0) if fac else None
            mods.append(rec)
    return mods, sources


def parse_bases(page_html, cls):
    bases, seen = [], set()
    for card in re.split(r'<div class="col">', page_html)[1:]:
        m = re.search(r'<a class="whiteitem [^"]*"[^>]*href="([^"]+)"[^>]*>([^<]+)</a>', card)
        if not m or m.group(1) in seen:
            continue
        seen.add(m.group(1))
        icon = re.search(r'<img[^>]*src="([^"]+)"', card)
        props = {}
        for p in re.findall(r'<div class="property">(.*?)</div>', card, re.S):
            t = clean(p)
            if ":" in t:
                k, v = t.split(":", 1)
                props[k.strip()] = v.strip()
        req = re.search(r'<div class="requirements">(.*?)</div>', card, re.S)
        req_text = clean(req.group(1)) if req else ""
        lvl = re.search(r"Level (\d+)", req_text)
        imps = [clean(x) for x in re.findall(r'<div class="implicitMod">(.*?)</div>', card, re.S)]
        bases.append({
            "n": html.unescape(m.group(2)).strip(),
            "href": m.group(1),
            "cls": cls,
            "lv": int(lvl.group(1)) if lvl else 1,
            "req": req_text.replace("Requires:", "").strip(),
            "props": props,
            "imp": imps,
            "icon": icon.group(1) if icon else None,
        })
    return bases


def base_page(base, mod_pages):
    cls = base["cls"]
    if cls == "Jewels":
        p = base["n"].replace(" ", "_")
        return p if p in mod_pages else None
    if cls in SPLIT_CLASSES:
        attrs = [a for a, key in (("str", "Armour"), ("dex", "Evasion Rating"), ("int", "Energy Shield"))
                 if key in base["props"]]
        p = cls + "_" + "_".join(attrs) if attrs else None
        return p if p in mod_pages else None
    return cls if cls in mod_pages else None


def fetch_prices(league, refresh):
    lg = urllib.parse.quote(league)
    prices, rates = {}, {}
    for t in NINJA_TYPES:
        try:
            body = get(f"{NINJA}exchange/current/overview?league={lg}&type={t}", f"ninja-{t}.json",
                       refresh=True, delay=0.3)
        except Exception as ex:
            log(f"  poe.ninja {t}: {ex}")
            continue
        o = json.loads(body)
        core = o.get("core") or {}
        r = dict(core.get("rates") or {})
        r[core.get("primary", "divine")] = 1
        div_per_primary = r.get("divine", 1)
        if not rates and "chaos" in r and "exalted" in r:
            rates = {"chaos": r["chaos"] / div_per_primary, "exalted": r["exalted"] / div_per_primary}
        names = {i["id"]: i["name"] for i in o.get("items", [])}
        for line in o.get("lines", []):
            n = names.get(line.get("id"))
            if n and line.get("primaryValue"):
                prices[n] = {
                    "d": round(line["primaryValue"] * div_per_primary, 6),
                    "v": round((line.get("volumePrimaryValue") or 0) * div_per_primary, 2),
                }
    return prices, rates


def write_js(path, var_call, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"{var_call}({json.dumps(payload, separators=(',', ':'), ensure_ascii=False)});\n",
                    encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", default=None, help="poe.ninja league (default: current softcore league)")
    ap.add_argument("--refresh", action="store_true", help="ignore cached poe2db pages")
    ap.add_argument("--prices-only", action="store_true")
    a = ap.parse_args()

    league = a.league
    if not league:
        leagues = json.loads(get(NINJA + "leagues", "ninja-leagues.json", refresh=True, delay=0.3))
        ids = [x["id"] for x in leagues]
        league = next((i for i in ids if not re.search(r"Standard|Hardcore|^HC |SSF|Early Access", i)), ids[0])
    log(f"league: {league}")
    prices, rates = fetch_prices(league, a.refresh)
    log(f"prices: {len(prices)} items, 1 div = {rates.get('exalted', 0):.0f} ex = {rates.get('chaos', 0):.1f} c")

    index_path = OUT / "index.js"
    if a.prices_only:
        old = index_path.read_text(encoding="utf-8")
        data = json.loads(old[old.index("(") + 1: old.rindex(")")])
    else:
        listing = get(POE2DB + "Modifiers", "Modifiers.html", a.refresh)
        mod_pages = sorted(set(re.findall(r'href="/us/([^"#]+)#ModifiersCalc"', listing)))
        log(f"poe2db: {len(mod_pages)} modifier pages")

        pages, page_html = [], {}
        for p in mod_pages:
            page_html[p] = get(POE2DB + p, f"{p}.html", a.refresh)
            view = mods_view(page_html[p])
            if not view:
                log(f"  {p}: no mod data, skipped")
                continue
            mods, sources = parse_mods(view)
            # Flask and charm pages carry no weights: assume equal ones and say so on the page.
            no_weights = not any(m["w"] > 0 for m in mods if m["src"] == "normal")
            if no_weights:
                for m in mods:
                    if m["src"] == "normal" and m["g"] in ("P", "S"):
                        m["w"] = 1
            write_js(OUT / "mods" / f"{p}.js", "P2C.loaded", {"page": p, "sources": sources, "mods": mods})
            normal = sum(1 for m in mods if m["src"] == "normal" and m["w"] > 0)
            pages.append({"key": p, "label": label(p), "group": group_of(p), "mods": normal,
                          "noWeights": no_weights})
            log(f"  {p}: {len(mods)} mods ({normal} rollable)")

        bases = []
        for cls in BASE_CLASSES:
            body = page_html.get(cls) or get(POE2DB + cls, f"{cls}.html", a.refresh)
            found = parse_bases(body, cls)
            for b in found:
                b["page"] = base_page(b, set(mod_pages))
            bases += [b for b in found if b["page"]]
            log(f"  {cls}: {len(found)} bases, {sum(1 for b in found if b['page'])} with a mod page")

        data = {"pages": pages, "bases": bases}

    data["meta"] = {
        "fetched": data.get("meta", {}).get("fetched") if a.prices_only else datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "pricesFetched": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "league": league,
        "chaosPerDivine": rates.get("chaos"),
        "exaltedPerDivine": rates.get("exalted"),
    }
    data["prices"] = prices
    write_js(index_path, "P2C.indexLoaded", data)
    log(f"wrote {index_path.relative_to(ROOT)}")


if __name__ == "__main__":
    sys.exit(main())
