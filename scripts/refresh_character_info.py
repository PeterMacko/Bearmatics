"""SCRUM-484: writes the data of the character info window (names game).

Run by hand, ONLY when Peter asks (prices change every day; the app shows their month). The app
itself never asks another site: it ships the two files this script writes:
  src/english/characterInfo.ts    types, height, weight, strengths
  src/english/characterPrices.ts  card prices, their month and the cards' HP (a file of its own,
                                  so the prices can be left out of a release)

Offline, from a CSV (one row per character, any order; columns as in COLUMNS below):
  python3 scripts/refresh_character_info.py --csv data.csv --month 2026-12
Online (PokeAPI's tables for the facts, TCGdex for Cardmarket's prices in EUR; about 2,500
requests, several minutes). --save-csv keeps the rows, to check them or to run offline again:
  python3 scripts/refresh_character_info.py --online --save-csv data.csv
Then: npx prettier --check src/english, npm test, and look at the changes with git diff.

The ids and their order come from POKEMON_PICTURES in src/logic/pexeso.ts. A missing or unknown
character, a missing field or a strange value stops the script before it writes anything. Every
file (also --save-csv) is first written beside its place and renamed at the very end, so a full
disk or Ctrl+C before that changes nothing either.

Prices: usual = the median of the trend price over all cards of the character; rarest = the
highest 30-day average of a card whose trend and 30-day average are at most 2x apart (this drops
one-off sales); a card's plain and holo print count separately. Rounding for the child happens in
the app (src/english/CharacterPrice.tsx).

HP (SCRUM-493) = the number printed on a card: usual = the median of all cards, rounded to tens;
rarest = that of the rarest card above (several at the same price: the highest); strongest = the
highest of all cards. A character's cards are "<name>", "<name> ..." and "Mega <name> ...", printed
ones only: the cards of the phone game TCG Pocket are left out.
"""
import argparse
import csv
import datetime
import http.client
import io
import json
import os
import re
import shutil
import statistics
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PICTURES = ROOT / "src/logic/pexeso.ts"
INFO = ROOT / "src/english/characterInfo.ts"
PRICES = ROOT / "src/english/characterPrices.ts"

# The app's id -> the id in the game tables (and in the CSV), where they differ.
TABLE_IDS = {"morpeko": "morpeko-full-belly"}
TYPES = (
    "bug dark dragon electric fairy fighting fire flying ghost grass ground ice normal poison "
    "psychic rock water"
).split()
COLUMNS = (
    "id types height_cm weight_kg health power defence speed cards usual_eur rarest_eur "
    "usual_hp rarest_hp strongest_hp"
).split()
STATS = {"health": "hp", "power": "attack", "defence": "defense", "speed": "speed"}
POKEAPI = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/"
TCGDEX = "https://api.tcgdex.net/v2/en/cards"
POCKET = "https://api.tcgdex.net/v2/en/series/tcgp"  # TCG Pocket: digital cards, never printed
# Cardmarket products TCGdex links to the wrong cards: their price is ignored.
# 554275: one product (4,675 EUR) on four different Mewtwo and Mew promo cards.
WRONG_PRODUCTS = {554275}
MAX_APART = 2
HPS = ("usual_hp", "rarest_hp", "strongest_hp")


def fail(message):
    """Stops the script; only for use before the first rename in write_all()."""
    sys.exit(f"refresh_character_info: {message}. Nothing was written.")


def app_ids():
    """The ids of POKEMON_PICTURES, in the app's order."""
    block = re.search(r"POKEMON_PICTURES = \[(.*?)\]", PICTURES.read_text(), re.S)
    ids = re.findall(r"'([a-z-]+)'", block.group(1)) if block else []
    if not ids:
        fail(f"no POKEMON_PICTURES in {PICTURES}")
    return ids


# ---------- Checks: the same for both sources ----------


def number(row, column, kind, low, high):
    raw = (row.get(column) or "").strip()
    try:
        value = kind(raw)
    except ValueError:
        fail(f"{row['id']}: {column} is {raw!r}")
    if not low <= value <= high:
        fail(f"{row['id']}: {column} is {raw}, expected {low} to {high}")
    return value


def checked(rows, ids):
    """The rows by the app's id, in the app's order, every field present and sensible."""
    by_id = {}
    for row in rows:
        missing = [column for column in COLUMNS if not (row.get(column) or "").strip()]
        if missing:
            fail(f"{row.get('id') or 'a row without id'}: no {', '.join(missing)}")
        if row["id"] in by_id:
            fail(f"{row['id']} is there twice")
        by_id[row["id"]] = row
    out = {}
    for app_id in ids:
        row = by_id.pop(TABLE_IDS.get(app_id, app_id), None) or by_id.pop(app_id, None)
        if row is None:
            fail(f"no row for {app_id}")
        types = row["types"].split("/")
        if not 1 <= len(types) <= 2 or len(set(types)) != len(types) or set(types) - set(TYPES):
            fail(f"{app_id}: types are {row['types']}")
        out[app_id] = {
            "types": types,
            "height_cm": number(row, "height_cm", int, 1, 3000),
            "weight_kg": number(row, "weight_kg", float, 0.1, 1000),
            **{stat: number(row, stat, int, 1, 255) for stat in STATS},
            "cards": number(row, "cards", int, 1, 5000),
            "usual_eur": number(row, "usual_eur", float, 0.01, 100_000),
            "rarest_eur": number(row, "rarest_eur", float, 0.01, 100_000),
            **{hp: number(row, hp, int, 10, 400) for hp in HPS},
        }
        if out[app_id]["usual_hp"] % 10:
            fail(f"{app_id}: usual_hp is {row['usual_hp']}, expected tens")
        if out[app_id]["strongest_hp"] < out[app_id]["rarest_hp"]:
            fail(f"{app_id}: the rarest card has more HP than the strongest one")
        if out[app_id]["strongest_hp"] < out[app_id]["usual_hp"] - 10:  # the usual HP is rounded
            fail(f"{app_id}: the usual card has more HP than the strongest one")
    if by_id:
        fail(f"not in the app: {', '.join(by_id)}")
    return out


# ---------- Online source ----------


def get(url):
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "bearmatics-refresh"})
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read().decode("utf-8")
        except (OSError, http.client.HTTPException) as error:
            # HTTPException: the connection was cut while reading (IncompleteRead).
            problem = error
            time.sleep(3 + 3 * attempt)
    fail(f"{url}: {problem}")


def facts(ids):
    """Types, height, weight, strengths and the English name, by the app's id (PokeAPI)."""

    def table(name):
        return list(csv.DictReader(io.StringIO(get(f"{POKEAPI}{name}.csv"))))

    pokemon = table("pokemon")
    type_names = {r["id"]: r["identifier"] for r in table("types")}
    stat_names = {r["id"]: r["identifier"] for r in table("stats")}
    names = {
        r["pokemon_species_id"]: r["name"]
        for r in table("pokemon_species_names")
        if r["local_language_id"] == "9"
    }
    types, stats = {}, {}
    for r in table("pokemon_types"):
        types.setdefault(r["pokemon_id"], {})[int(r["slot"])] = type_names[r["type_id"]]
    for r in table("pokemon_stats"):
        stats.setdefault(r["pokemon_id"], {})[stat_names[r["stat_id"]]] = r["base_stat"]
    by_name = {r["identifier"]: r for r in pokemon}
    out = {}
    for app_id in ids:
        r = by_name.get(TABLE_IDS.get(app_id, app_id))
        if r is None:
            fail(f"PokeAPI has no {app_id}")
        slots = types[r["id"]]
        out[app_id] = {
            "name": names[r["species_id"]],
            "types": "/".join(slots[slot] for slot in sorted(slots)),
            "height_cm": str(int(r["height"]) * 10),
            "weight_kg": str(int(r["weight"]) / 10),
            **{ours: stats[r["id"]][theirs] for ours, theirs in STATS.items()},
        }
    return out


def cardmarket(card):
    """The card's prices; empty without any, or when they belong to another product."""
    found = (card.get("pricing") or {}).get("cardmarket") or {}
    return {} if found.get("idProduct") in WRONG_PRODUCTS else found


def pocket_sets():
    """The ids of the digital sets."""
    sets = {s["id"] for s in json.loads(get(POCKET)).get("sets") or []}
    if not sets:
        fail("TCGdex lists no TCG Pocket sets, so digital cards cannot be left out")
    return sets


def usual_price(cards):
    """The median trend price; None without any price."""
    trends = [
        c.get("trend") or c.get("avg") or c.get("trend-holo") for c in map(cardmarket, cards)
    ]
    priced = [price for price in trends if price]
    return round(statistics.median(priced), 2) if priced else None


def rarest_card(cards):
    """(price, HP) of the card with the highest 30-day average whose trend is at most 2x away
    from it; of several cards at that price, the one with the most HP."""
    reliable = []
    for card in cards:
        c = cardmarket(card)
        for kind in ("", "-holo"):  # the plain and the (reverse) holo print of the same card
            trend, average = c.get(f"trend{kind}"), c.get(f"avg30{kind}")
            if trend and average and max(trend, average) <= MAX_APART * min(trend, average):
                reliable.append((round(average, 2), card.get("hp") or 0))
    return max(reliable, default=(None, None))


def usual_hp(hps):
    """The median, rounded to tens (a 5 goes up)."""
    return int((statistics.median(hps) + 5) // 10 * 10)


def is_card_of(name, card_name):
    """"<name>", "<name> <suffix>" or "Mega <name> <suffix>"; not "Dark <name>" or a pair."""
    return f"{card_name} ".startswith((f"{name} ", f"Mega {name} "))


def prices(app_id, name, digital):
    """Number of printed cards, usual and rarest price and the HP of the character's cards."""
    found = json.loads(get(f"{TCGDEX}?name={urllib.parse.quote(name)}"))
    found = [c for c in found if is_card_of(name, c["name"])]
    with ThreadPoolExecutor(4) as pool:
        urls = [f"{TCGDEX}/{urllib.parse.quote(c['id'])}" for c in found]
        cards = [json.loads(text) for text in pool.map(get, urls)]
    cards = [card for card in cards if card["set"]["id"] not in digital]
    usual, (rarest, rarest_hp) = usual_price(cards), rarest_card(cards)
    if usual is None or rarest is None:
        fail(f"no price for {app_id}")
    hps = [card["hp"] for card in cards if card.get("hp")]
    if not hps or not rarest_hp:
        fail(f"no HP for {app_id}")
    return {
        "cards": str(len(cards)),
        "usual_eur": str(usual),
        "rarest_eur": str(rarest),
        "usual_hp": str(usual_hp(hps)),
        "rarest_hp": str(rarest_hp),
        "strongest_hp": str(max(hps)),
    }


def online_rows(ids):
    rows, digital = [], pocket_sets()
    for app_id, fact in facts(ids).items():
        name = fact.pop("name")
        rows.append({"id": app_id, **fact, **prices(app_id, name, digital)})
        print(f"{len(rows)}/{len(ids)} {app_id}", flush=True)
    return rows


# ---------- The files ----------

GENERATED = "// Written by scripts/refresh_character_info.py (see its header): do not edit by hand.\n"


def info_file(data):
    types = "".join(f"  '{name}',\n" for name in TYPES)
    rows = "".join(
        f"  {app_id}: {{\n"
        f"    types: [{', '.join(repr(name) for name in row['types'])}],\n"
        f"    heightCm: {row['height_cm']},\n"
        f"    weightKg: {row['weight_kg']:g},\n"
        + "".join(f"    {stat}: {row[stat]},\n" for stat in STATS)
        + "  },\n"
        for app_id, row in data.items()
    )
    return (
        "// SCRUM-484: the facts of the character info window (names game), one entry per picture.\n"
        f"{GENERATED}"
        "import type { PokemonPicture } from '../logic/pexeso';\n\n"
        f"export const CHARACTER_TYPES = [\n{types}] as const;\n"
        "export type CharacterType = (typeof CHARACTER_TYPES)[number];\n\n"
        "export type CharacterInfo = Readonly<{\n"
        "  /** One or two, the main one first. */\n"
        "  types: readonly CharacterType[];\n"
        "  heightCm: number;\n"
        "  weightKg: number;\n"
        "  /** The strengths: the game's base values (HP, attack, defence, speed). */\n"
        "  health: number;\n"
        "  power: number;\n"
        "  defence: number;\n"
        "  speed: number;\n"
        "}>;\n\n"
        f"export const CHARACTER_INFO: Readonly<Record<PokemonPicture, CharacterInfo>> = {{\n{rows}}};\n"
    )


def prices_file(data, month):
    rows = "".join(
        f"  {app_id}: {{\n"
        f"    usualEur: {row['usual_eur']:.10g},\n"
        f"    rarestEur: {row['rarest_eur']:.10g},\n"
        f"    cards: {row['cards']},\n"
        f"    usualHp: {row['usual_hp']},\n"
        f"    rarestHp: {row['rarest_hp']},\n"
        f"    strongestHp: {row['strongest_hp']},\n"
        "  },\n"
        for app_id, row in data.items()
    )
    return (
        "// SCRUM-484: card prices for the character info window (Cardmarket, via TCGdex), and the\n"
        "// HP printed on the cards (SCRUM-493, TCGdex).\n"
        f"{GENERATED}"
        "// Only CharacterPrice.tsx uses this file (README: how to leave the prices out).\n"
        "import type { PokemonPicture } from '../logic/pexeso';\n\n"
        "/** The month of every price below (year-month). */\n"
        f"export const PRICE_MONTH = '{month}';\n\n"
        "export type CharacterPrices = Readonly<{\n"
        "  /** The median trend price of all its cards. */\n"
        "  usualEur: number;\n"
        "  /** The highest reliable 30-day average of one card. */\n"
        "  rarestEur: number;\n"
        "  /** How many different printed cards there are, Mega cards too. */\n"
        "  cards: number;\n"
        "  /** The median HP of all its cards, in tens. */\n"
        "  usualHp: number;\n"
        "  /** The HP of the card with the rarest price. */\n"
        "  rarestHp: number;\n"
        "  /** The highest HP of any of its cards. */\n"
        "  strongestHp: number;\n"
        "}>;\n\n"
        "export const CHARACTER_PRICES: Readonly<Record<PokemonPicture, CharacterPrices>> = {\n"
        f"{rows}}};\n"
    )


def csv_file(rows):
    file = io.StringIO(newline="")
    writer = csv.DictWriter(file, COLUMNS, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        extra = [str(column) for column in row if column not in COLUMNS]
        if extra:
            fail(f"{row['id']}: --save-csv would lose the unknown column {', '.join(extra)}")
        writer.writerow(row)
    return file.getvalue()


def write_all(texts):
    """Writes every {path: text}: temporary files beside the targets first, then the renames."""
    targets = [path.resolve() for path in texts]
    temporary = [path.with_name(f".{path.name}.{os.getpid()}.tmp") for path in targets]
    done = []
    try:
        try:
            for path, temp, text in zip(targets, temporary, texts.values()):
                temp.write_bytes(text.encode("utf-8"))
                if path.exists():
                    shutil.copymode(path, temp)
        except OSError as error:
            fail(f"cannot write: {error}")
        for path, temp in zip(targets, temporary):
            try:
                os.replace(temp, path)
            except OSError as error:
                if not done:
                    fail(f"cannot write: {error}")
                sys.exit(
                    f"refresh_character_info: {error}. Already written: {', '.join(done)}. "
                    "The files may not belong together: run the script again."
                )
            done.append(path.name)
    finally:
        for temp in temporary:
            temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description="Data of the character info window.")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--csv", type=Path, help="offline: take the rows from this file")
    source.add_argument("--online", action="store_true", help="fetch facts and prices")
    parser.add_argument("--month", help="month of the prices, YYYY-MM (needed with --csv)")
    parser.add_argument("--save-csv", type=Path, help="also write the rows to this file")
    args = parser.parse_args()
    if args.csv and not args.month:
        parser.error("--csv needs --month: the month its prices were taken")
    month = args.month or datetime.date.today().strftime("%Y-%m")
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", month):
        parser.error("--month must be YYYY-MM")
    ids = app_ids()
    if args.csv:
        try:
            with open(args.csv, newline="", encoding="utf-8") as file:
                rows = list(csv.DictReader(file))
        except (OSError, UnicodeDecodeError, csv.Error) as error:
            fail(f"cannot read {args.csv}: {error}")
    else:
        rows = online_rows(ids)
    data = checked(rows, ids)
    texts = {INFO: info_file(data), PRICES: prices_file(data, month)}
    if args.save_csv:
        texts[args.save_csv] = csv_file(rows)
    write_all(texts)
    print(f"{len(data)} characters, prices of {month}: {', '.join(path.name for path in texts)}")


if __name__ == "__main__":
    main()
