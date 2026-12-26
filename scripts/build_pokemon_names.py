"""SCRUM-398, SCRUM-477: the spoken Pokémon names for English levels 4-5 (Kokoro-82M, voice bf_emma).

Same voice and format as the English words (build_words.py, whose functions this script reuses):
kokoro-onnx, bf_emma, lang en-gb, speed 0.9, silence trim at -45 dB, loudnorm I=-16:TP=-1.5:LRA=11,
mono 24 kHz 64 kbps MP3. Synthesized speech only: no clips or sounds from the games or cartoons.
The ids come from POKEMON_PICTURES in src/logic/pexeso.ts (one source of truth). Every take is
cleaned the same way: Kokoro's short voiced lead-in before a lone word ("a-Togepi") is cut at the
consonant gap, then the onset-hiss rule of fix_onset.py and, for s-names, the lead-in rule of fix_s.py.
Names after the first 15 use clean_start and clean_end, which also work when a later syllable is stressed.

Usage (Kokoro model files next to build_words.py, as for the words; runs offline):
  python scripts/build_pokemon_names.py [--only id,id | --all]
      writes public/audio/pokemon/<id>.mp3 with the input chosen in SPELLINGS (plain name if
      absent): by default only the files that are missing, so approved files are never rewritten;
      --only rebuilds the given ids, --all every id
  python scripts/build_pokemon_names.py --variants DIR [--only id,id]
      writes DIR/<id>-<n>.mp3 candidates (1 plain, 2 "Name!", 3 "Name." or a respelling,
      4 explicit phonemes; for a MISREAD name three takes of its phonemes, then the other reading),
      checks each one (Whisper small.en + medium.en told the names, small.en
      without them, onset hiss, weak first p/t/k, trailing hump after a final stop, duration,
      loudness) into DIR/report.json, and the listening files
      DIR/variants-<id>.mp3 (candidates in order, 1.2 s apart) and DIR/listen-all.mp3 (the
      SPELLINGS picks in POKEMON_PICTURES order, 0.8 s apart)
  python scripts/build_pokemon_names.py --listen-all FILE [--only id,id]
      joins the shipped public/audio/pokemon files (all, or the given ids in the given order)
      into one listening file (0.8 s apart)
Swap in another candidate: put its input from DIR/report.json ("input") into SPELLINGS and run
the first command with --only <id>. Kokoro is deterministic, so a rerun reproduces the same files.
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

try:  # macs4 has no system ffmpeg
    import static_ffmpeg

    static_ffmpeg.add_paths()
except ImportError:
    pass

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import fix_onset  # noqa: E402  (onset class -> how much sound may precede voicing)
import fix_s  # noqa: E402  (frame classes: level, high-frequency and voiced share)
import hiss  # noqa: E402  (onset-hiss scan, MP3 loader)

REPO = HERE.parent
SOURCE = REPO / "src" / "logic" / "pexeso.ts"
NAMES_SOURCE = REPO / "src" / "i18n" / "logic.ts"
OUT = REPO / "public" / "audio" / "pokemon"
VOICE, LANG, SPEED = "bf_emma", "en-gb", 0.9
PH = "phonemes:"

# Candidate 3 where espeak misreads the name: a respelling it reads closer to the target.
RESPELLINGS = {
    "pikachu": "Peekachoo",  # plain: pɪkˈatʃuː (pi-KA-choo)
    "jigglypuff": "Jiggly-puff",
    "gengar": "Ghengar",  # plain: dʒˈɛŋɡə (soft g)
    "eevee": "Ee-vee",
    "togepi": "Toe-ghep-ee",  # plain: tˈəʊdʒpi (TOHJ-pee)
    "poliwag": "Polly-wag",
    "caterpie": "Caterpee",  # plain: kˈatəpˌaɪ (KAT-er-pie)
    "diglett": "Dig-let",
    # Another reading that is also heard, offered next to the target in PHONEMES.
    "zarude": PH + "zɑːɹˈuːd",  # zah-ROOD (Serebii's guide)
    "pangoro": "Pangoro",  # espeak: paŋɡˈɔːɹəʊ (pan-GOR-oh)
    "skwovet": PH + "skwˈɒvɪt",  # SKWOV-it
    "ariados": PH + "ˈɑːɹɪədˌɒs",  # AR-ee-uh-doss (an older handbook)
    "arrokuda": PH + "ˌaɹəkˈuːdə",  # ARR-uh-KOO-duh
    "charizard": PH + "tʃˈaɹɪzˌɑːd",  # CHA-ri-zard, short a
    "gyarados": PH + "ɡˈeəɹədˌɒs",  # GAIR-uh-doss
    "pidgeot": PH + "pˈɪdʒɪt",  # PIJ-it (an older handbook)
}
# Candidate 4: explicit phonemes (espeak-style IPA in Kokoro's vocabulary) for the target.
PHONEMES = {
    "pikachu": "pˈiːkətʃˌuː",  # PEE-kə-choo
    "charmander": "tʃˈɑːmˌandə",  # CHAR-man-dər
    "squirtle": "skwˈɜːtᵊl",  # SKWUR-təl
    "bulbasaur": "bˈʌlbəsˌɔː",  # BUL-bə-sor
    "jigglypuff": "dʒˈɪɡliːpˌʌf",  # JIG-lee-puff
    "gengar": "ɡˈɛŋɡɑː",  # GHEN-gar
    "snorlax": "snˈɔːlˌaks",  # SNOR-laks
    "eevee": "ˈiːvˌiː",  # EE-vee
    "togepi": "tˈəʊɡɛpˌiː",  # TOH-geh-pee
    "poliwag": "pˈɒliːwˌaɡ",  # POL-ee-wag
    "caterpie": "kˈatəpiː",  # KAT-ər-pee
    "diglett": "dˈɪɡlət",  # DIG-lət
    "zarude": "zəɹˈuːd",  # zuh-ROOD
    "celebi": "sˈɛləbˌiː",  # SEL-uh-bee
    "hoothoot": "hˈuːthˌuːt",  # HOOT-hoot
    "pangoro": "pˈaŋɡəʊɹˌəʊ",  # PAN-go-roh
    "skwovet": "skwˈʌvɛt",  # SKWUH-vet
    "ariados": "ˈeəɹɪədˌəʊs",  # AIR-ee-uh-dose
    "wobbuffet": "wˈɒbəfˌɛt",  # WAH-buh-fett
    "meowth": "miːˈaʊθ",  # mee-OWTH
    "eldegoss": "ˈɛldəɡˌɒs",  # EL-duh-goss
    "arrokuda": "ˌeəɹəʊkˈuːdə",  # AIR-oh-KOO-duh
    "dedenne": "dɛdˈɛneɪ",  # deh-DEN-nay
    "morpeko": "mɔːpˈɛkəʊ",  # mor-PEH-koh
    "wooloo": "wˈuːluː",  # WOO-loo
    "growlithe": "ɡɹˈaʊlɪθ",  # GROWL-ith
    "mewtwo": "mjˈuːtuː",  # MYOO-too
    "venusaur": "vˈiːnəsˌɔː",  # VEE-nuh-sor
    "charizard": "tʃˈɑːɹɪzˌɑːd",  # CHAR-ih-zard
    "gyarados": "ɡˈeəɹədˌəʊs",  # GAIR-uh-dohs, hard g
    "nidoqueen": "nˈiːdəʊkwˌiːn",  # NEE-doh-kween
    "vaporeon": "veɪpˈɔːɹiːˌɒn",  # vay-POR-ee-on
    "pidgeot": "pˈɪdʒiːˌɒt",  # PIJ-ee-ot
    "hitmonlee": "hˈɪtmɒnlˈiː",  # HIT-mon-LEE
    "dewgong": "dˈuːɡɒŋ",  # DOO-gong
    "wigglytuff": "wˈɪɡliːtˌʌf",  # WIG-lee-tuff
}
# Names (SCRUM-477) espeak reads wrongly from their spelling, so the plain text is no candidate:
# 1 phonemes, 2 phonemes!, 3 phonemes. (three takes of the target), 4 the RESPELLINGS entry.
MISREAD = {
    "zarude",  # zˈɑːɹuːd
    "celebi",  # sˈɛlɪbˌaɪ
    "hoothoot",  # hˈuːθuːt
    "pangoro",  # paŋɡˈɔːɹəʊ
    "skwovet",  # ˈɛskwˈɒvɪt
    "ariados",  # ˌaɹɪˈɑːdəʊz
    "wobbuffet",  # wˈɒbʌfɪt
    "arrokuda",  # ˌaɹəʊkjˈuːdə
    "dedenne",  # dɛdˈɛn
    "morpeko",  # mɔːpˈiːkəʊ
    "wooloo",  # wˈʊluː
    "growlithe",  # ɡɹˈaʊlaɪð
    "mewtwo",  # mjˈuːtwəʊ
    "venusaur",  # vˈɛnjuːsˌɔː
    "charizard",  # tʃˈɑːɹɪzəd
    "gyarados",  # dʒjaɹˈɑːdəʊz
    "nidoqueen",  # nˈɪdəkwˌiːn
    "vaporeon",  # vˈeɪpɔːɹɪən
    "pidgeot",  # pˈɪdʒɒt
    "hitmonlee",  # hˈɪtmənlˌiː
    "dewgong",  # djˈuːɡɒŋ
}
# The input each app file uses (text, or PH + phonemes); an id missing here = the plain name.
# Picked from the --variants checks (Whisper, onset, loudness) and closeness to the target;
# Peter approves every name by ear.
SPELLINGS: dict[str, str] = {
    "pikachu": "Peekachoo",
    "squirtle": PH + PHONEMES["squirtle"],  # same sound as plain, which lands at -17.1 LUFS
    "jigglypuff": "Jiggly-puff",
    "gengar": PH + PHONEMES["gengar"],
    "eevee": "Eevee!",
    "togepi": PH + PHONEMES["togepi"],
    "oddish": "Oddish.",
    "caterpie": "Caterpee",
    # SCRUM-477: the target phonemes for every misread name; "!" or "." where that take is cleaner or
    # closer to -16 LUFS.
    **{pid: PH + PHONEMES[pid] for pid in sorted(MISREAD)},
    "hoothoot": PH + PHONEMES["hoothoot"] + "!",
    "ariados": PH + PHONEMES["ariados"] + ".",
    "wobbuffet": PH + PHONEMES["wobbuffet"] + "!",
    "morpeko": PH + PHONEMES["morpeko"] + "!",
    "wooloo": PH + PHONEMES["wooloo"] + "!",
    "mewtwo": PH + PHONEMES["mewtwo"] + "!",
    "venusaur": PH + PHONEMES["venusaur"] + ".",
    "eldegoss": PH + PHONEMES["eldegoss"],
    "falinks": "Falinks.",
    "gossifleur": "Gossifleur.",
    "psyduck": "Psyduck!",
    "mew": "Mew!",
    "golduck": "Golduck!",
    "vulpix": "Vulpix!",
    "sandslash": "Sandslash!",
    "rapidash": "Rapidash!",
}
# Onset class overrides for fix_onset's rule (j is an affricate: keep its short burst).
ONSET = {"jigglypuff": "stop"}
# Names whose first letter is not their first sound, spelled by sound for the onset rules.
SOUNDS = {"celebi": "selebi", "psyduck": "syduck"}
# The first 15 names (SCRUM-398): approved by ear, so they keep their first clean-up rules and a rerun
# still gives the same bytes. Every later name gets clean_start and clean_end instead.
FIRST_SET = {
    "pikachu", "charmander", "squirtle", "bulbasaur", "jigglypuff", "gengar", "snorlax", "eevee",
    "dragonite", "togepi", "magikarp", "poliwag", "oddish", "caterpie", "diglett",
}
# clean_start: how many ms before the first full vowel the name may start, by its first sound.
BEFORE_VOWEL_MS = {"v": 70, "z": 100, "h": 70, "w": 70, "r": 80, "f": 90, **dict.fromkeys("aeiou", 10)}

bw = None  # build_words, imported in main(): it loads Kokoro and Whisper small.en


def read_ids(source: Path = SOURCE) -> list[str]:
    """The ids of POKEMON_PICTURES in pexeso.ts; stops on anything unexpected."""
    text = source.read_text(encoding="utf-8")
    found = re.findall(r"export const POKEMON_PICTURES = \[(.*?)\] as const;", text, re.S)
    if len(found) != 1:
        sys.exit(f"build_pokemon_names: cannot find POKEMON_PICTURES in {source}")
    ids = re.findall(r"'([a-z]+)'", found[0])
    rest = re.sub(r"'[a-z]+'|[\s,]", "", found[0])
    if rest or not ids or len(set(ids)) != len(ids):
        sys.exit(f"build_pokemon_names: unexpected POKEMON_PICTURES list: {found[0]!r}")
    return ids


def sound(pid: str) -> str:
    return SOUNDS.get(pid, pid)


def onset(pid: str) -> str:
    return ONSET.get(pid, fix_onset.onset_class(sound(pid)))


def name(pid: str) -> str:
    return pid.capitalize()


def read_display_names(source: Path = NAMES_SOURCE) -> dict[str, str]:
    """The names the buttons show: pokemonNames in src/i18n/logic.ts (the single display list)."""
    text = source.read_text(encoding="utf-8")
    found = re.findall(r"export const pokemonNames = \{(.*?)\} as const;", text, re.S)
    if len(found) != 1:
        sys.exit(f"build_pokemon_names: cannot find pokemonNames in {source}")
    return dict(re.findall(r"([a-z]+): '([^']+)'", found[0]))


def validate(ids: list[str], names: dict[str, str] | None = None) -> None:
    """Stops before any synthesis (SCRUM-399 review I8) when an override table has a key that is
    not an id (a stale or mistyped key would silently give the plain, mispronounced take), or when
    the spoken text (the capitalised id) differs from the display name the buttons show."""
    stale = sorted((set(SPELLINGS) | set(RESPELLINGS) | set(PHONEMES) | set(ONSET)
                    | set(SOUNDS) | set(FIRST_SET) | set(MISREAD)) - set(ids))
    if stale:
        sys.exit(f"build_pokemon_names: override keys that are not ids: {stale}")
    shown = read_display_names() if names is None else names
    wrong = {pid: shown.get(pid) for pid in ids if shown.get(pid) != name(pid)}
    if wrong:
        sys.exit(f"build_pokemon_names: spoken text differs from the display names: {wrong}")


def candidates(pid: str) -> list[tuple[str, str]]:
    """(kind, input) in the fixed play order of variants-<id>.mp3, at most 4."""
    if pid in MISREAD:
        target = PH + PHONEMES[pid]
        out = [("phonemes", target), ("phonemes exclaim", f"{target}!"), ("phonemes stop", f"{target}.")]
        return out + [("other reading", RESPELLINGS[pid])] if pid in RESPELLINGS else out
    out = [("plain", name(pid)), ("exclaim", f"{name(pid)}!")]
    if pid in RESPELLINGS:
        out.append(("spelling", RESPELLINGS[pid]))
    else:
        out.append(("stop", f"{name(pid)}."))
    if pid in PHONEMES:
        out.append(("phonemes", PH + PHONEMES[pid]))
    return out


def phonemes_of(text: str) -> str:
    return text[len(PH):] if text.startswith(PH) else bw.kokoro.tokenizer.phonemize(text, LANG)


def trim_onset(audio: np.ndarray, pid: str) -> tuple[np.ndarray, int]:
    """fix_onset's rule in memory: drop unvoiced sound before voicing beyond what the first sound needs."""
    first_audible, first_voiced, _ = hiss.analyse(audio)
    start = max(first_audible, first_voiced - fix_onset.KEEP_MS[onset(pid)] // 10)
    removed = (start - first_audible) * 10
    if removed < 20:
        return audio, 0
    return bw.fade_in(audio[start * hiss.FRAME:], 0.008), removed


def trim_s_lead(audio: np.ndarray) -> tuple[np.ndarray, int]:
    """fix_s's rule in memory for s-names: cut a voiced lead-in ("a-Snorlax") before the initial s."""
    db, hi, lo = fix_s.classes(audio)
    run = next((i for i in range(len(db) - 4) if all(hi[i + k] > 0.5 and db[i + k] > -30 for k in range(4))), None)
    if run is None or run > 15:  # only the word's initial s (first 150 ms)
        return audio, 0
    if sum(1 for i in range(run) if lo[i] > 0.5 and db[i] > -35) < 2:
        return audio, 0
    # fix_s keeps one frame before the hiss; skip it when it is still the voiced lead-in.
    first = run - 1 if run > 0 and lo[run - 1] <= 0.5 else run
    start = first * hiss.FRAME
    return bw.fade_in(audio[start:], 0.006), start * 1000 // hiss.RATE


def cut_lead_in(audio: np.ndarray, pid: str) -> tuple[np.ndarray, int]:
    """Kokoro's short voiced lead-in before a lone name (heard by Whisper as "A togepi", "The
    Poliwag", "It's Charmander"): a voiced hump of at most 80 ms in the first 250 ms, then a
    consonant gap of 20-160 ms (closure or burst/frication), then the stressed vowel (80 ms above
    -25 dB) at least 3 dB louder than the hump. Every FIRST_SET name is stressed on its first
    syllable, so a short weaker hump before it is not part of the name. Cut at the quietest frame of the gap.
    s-names are left to fix_s's rule; a vowel start (Eevee, Oddish) has no gap to cut at."""
    if pid.startswith(("s", "a", "e", "i", "o", "u")):
        return audio, 0
    db, hi, lo = fix_s.classes(audio)
    n = len(db)
    s0 = next((i for i in range(min(n, 25)) if db[i] > -30 and lo[i] > 0.5), None)
    if s0 is None:
        return audio, 0
    e = next((i for i in range(s0 + 1, n) if db[i] < -25 or hi[i] > 0.4), n)
    if not 2 <= e - s0 <= 8:  # a long first vowel is the name's own stressed syllable
        return audio, 0
    v = next((i for i in range(e + 2, min(n - 8, e + 17))
              if all(db[i + k] > -25 and hi[i + k] < 0.4 for k in range(8))), None)
    if v is None or db[v:v + 8].max() < db[s0:e].max() + 3:
        return audio, 0
    gap = range(e, v)
    quietest = min(gap, key=lambda i: db[i])
    # A closure (silence) in the gap: cut there. Lead-in vowel straight into aspiration ("a-tToh"):
    # cut where the noise starts, so no voiced tail of the lead-in stays.
    cut = quietest if db[quietest] < -30 else next((i for i in gap if hi[i] > 0.4), quietest)
    return bw.fade_in(audio[cut * hiss.FRAME:], 0.005), cut * 10


def first_vowel(db: np.ndarray, hi: np.ndarray, lo: np.ndarray) -> int:
    """The first full vowel: 4 of 5 voiced frames within 6.5 dB of the loudest one. Kokoro's lead-in and
    voiced consonants are weaker, but an unstressed first syllable (Dedenne, Vaporeon) is not."""
    full = (db > -6.5) & (lo > 0.5) & (hi < 0.4)
    return next((i for i in range(len(db) - 5) if full[i] and full[i:i + 5].sum() >= 4), 0)


def clean_start(audio: np.ndarray, pid: str) -> tuple[np.ndarray, int]:
    """Start a later name at its own first consonant, measured back from its first full vowel, so the
    stress of the name does not matter. Stops and ch: the closure after the lead-in (quietest frame of
    the last 160 ms).
    m, n: the last 70 ms of the hum. v z h w r f: at most BEFORE_VOWEL_MS. Vowels: just before the vowel
    (drops creaky pulses). s is left to fix_s's rule."""
    first = sound(pid)[0]
    if first == "s":
        return audio, 0
    db, hi, lo = fix_s.classes(audio)
    vowel = first_vowel(db, hi, lo)
    if not 2 <= vowel <= 35:
        sys.exit(f"build_pokemon_names: no first vowel found in {pid}")
    if first in BEFORE_VOWEL_MS:
        cut = vowel - BEFORE_VOWEL_MS[first] // 10
    elif first in "mn":
        hum = next((i + 1 for i in range(vowel - 1, -1, -1) if db[i] < -20), 0)
        # The mouth opens (3.5-4.9 kHz jumps up) where the hum ends; a longer hum starts with a lead-in.
        f = hiss.frames(audio) * np.hanning(hiss.FRAME)
        freqs = np.fft.rfftfreq(hiss.FRAME, 1 / hiss.RATE)
        upper = 10 * np.log10((np.abs(np.fft.rfft(f)) ** 2)[:, (freqs >= 3500) & (freqs < 4900)].sum(1) + 1e-9)
        opening = max(range(hum + 3, hum + 16), key=lambda i: upper[i:i + 3].mean() - upper[i - 3:i].mean())
        cut = max(hum, opening - 7)
    else:
        voiced = [i for i in range(vowel) if db[i] > -20 and lo[i] > 0.5]  # the lead-in, if there is one
        gap = range(max(voiced[0], vowel - 16), vowel - 1) if voiced else []
        quietest = min(gap, key=lambda i: db[i], default=0)
        cut = quietest if db[quietest] < -18 else 0
    cut = max(cut, int(np.argmax(db > -40)))
    return bw.fade_in(audio[cut * hiss.FRAME:], 0.03 if first in "mn" else 0.008), cut * 10


def clean_end(audio: np.ndarray, phonemes: str) -> tuple[np.ndarray, int]:
    """Drop the breath or click Kokoro adds after a name that ends in a vowel, l, m, n or ng: fade out
    over 60 ms, up to 30 ms after the last voiced frame."""
    if phonemes.rstrip(" .!?ˈˌː")[-1:] in set("ptkbdɡszʃfθ"):
        return audio, 0
    db, hi, lo = fix_s.classes(audio)
    last = max(i for i in range(len(db)) if db[i] > -20 and lo[i] > 0.5 and hi[i] < 0.4)
    end = min(len(audio), (last + 4) * hiss.FRAME)
    out = audio[:end].copy()
    fade = 6 * hiss.FRAME
    out[-fade:] *= np.linspace(1, 0, fade)
    return out, (len(audio) - end) * 1000 // hiss.RATE


def make(pid: str, text: str) -> tuple[np.ndarray, dict]:
    """Synthesize one input and clean its start, the same way for candidates and app files."""
    is_ph = text.startswith(PH)
    samples, rate = bw.kokoro.create(text[len(PH):] if is_ph else text, voice=VOICE, speed=SPEED, lang=LANG,
                                     is_phonemes=is_ph)
    assert rate == bw.RATE
    audio = bw.trim_silence(np.asarray(samples, np.float32))
    end_ms = onset_ms = 0
    if pid in FIRST_SET:
        audio, lead_ms = cut_lead_in(audio, pid)
        audio, onset_ms = trim_onset(audio, pid)
    else:
        audio, end_ms = clean_end(audio, phonemes_of(text))
        audio, lead_ms = clean_start(audio, pid)
    s_ms = 0
    if sound(pid).startswith("s"):
        audio, s_ms = trim_s_lead(audio)
    return audio, {"lead_in_cut_ms": lead_ms, "onset_trim_ms": onset_ms, "s_lead_trim_ms": s_ms,
                   "end_cut_ms": end_ms}


def lufs(path: Path) -> float:
    err = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128", "-f", "null", "-"],
                         capture_output=True, text=True, check=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", err)[-1])


def initial_burst_db(a: np.ndarray, pid: str) -> float | None:
    """Level (dB below the peak) of the p/t/k burst before the first voiced frame of a name starting
    with a voiceless stop. Below -40 dB the stop is hardly audible: "Pikachu" heard as "(B)ikachu",
    or the first vowel sounds like a lead-in ("a-Pikachu"). None for other first sounds."""
    if not sound(pid).startswith(("p", "t", "k", "c")) or pid.startswith("ch"):
        return None
    db, hi, lo = fix_s.classes(a)
    first_voiced = int(np.argmax((db > -30) & (lo > 0.5)))  # not the quiet closure murmur
    burst = [db[i] for i in range(first_voiced) if lo[i] <= 0.5]
    return round(float(max(burst)), 1) if burst else -99.0


def trailing(a: np.ndarray, phonemes: str) -> dict | None:
    """A trailing vowel after the final stop/fricative ("Diglett-a"): the last loud voiced frame
    (within 10 dB of the peak) comes after a dip of more than 40 dB and no burst/frication follows
    it, so the final consonant was not the end. None when the name ends in a vowel or l."""
    if phonemes.rstrip(" .!?ˈˌː")[-1:] not in set("ptkbdɡsʃf"):
        return None
    db, hi, _ = fix_s.classes(a)
    last = max(i for i in range(len(db)) if db[i] > -10 and hi[i] < 0.4)
    dips = [i for i in range(max(0, last - 55), last) if db[i] < -40]
    noise_after = any(hi[j] > 0.3 and db[j] > -45 for j in range(last + 1, len(db)))
    if dips and not noise_after:
        return {"dip_ms": dips[-1] * 10, "hump_ms": last * 10, "end_ms": len(db) * 10}
    return None


def concat(paths: list[Path], gap: float, out: Path) -> int:
    """Join MP3s with silence between them into one listening MP3 (no other processing)."""
    silence = np.zeros(int(gap * hiss.RATE), np.float32)
    parts = []
    for p in paths:
        parts += [hiss.load(p), silence]
    wav = out.with_suffix(".wav")
    sf.write(wav, np.concatenate(parts[:-1]), hiss.RATE)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-ar", str(hiss.RATE), "-ac", "1",
                    "-b:a", "64k", str(out)], check=True)
    wav.unlink()
    return out.stat().st_size


class Checker:
    """Whisper small.en (build_words') and medium.en, told all the names: a sanity check of what they hear."""

    def __init__(self, ids: list[str]):
        from faster_whisper import WhisperModel

        names = [name(i) for i in ids]
        self.prompt = "Pokémon names: " + ", ".join(names) + "."
        self.hotwords = " ".join(names)
        self.medium = WhisperModel("medium.en", device="cpu", compute_type="int8", cpu_threads=2)

    def hear(self, model, a24: np.ndarray) -> str:
        pad = np.zeros(8000, np.float32)
        a16 = np.concatenate([pad, bw.to16k(a24), pad])
        segments, _ = model.transcribe(a16, beam_size=5, language="en", condition_on_previous_text=False,
                                       initial_prompt=self.prompt, hotwords=self.hotwords)
        return " ".join(s.text.strip() for s in segments)

    def check(self, pid: str, path: Path, phonemes: str) -> dict:
        a = hiss.load(path)
        duration = len(a) / hiss.RATE
        _, _, hiss_frames = hiss.analyse(a)
        db, _, lo = fix_s.classes(a)
        voiced_ms = int(np.argmax((db > -40) & (lo > 0.35))) * 10 - int(np.argmax(db > -40)) * 10
        row = {"duration": round(duration, 3), "lufs": lufs(path),
               "small": self.hear(bw.whisper, a), "medium": self.hear(self.medium, a),
               "small_plain": " ".join(w for w, _, _ in bw.hear(a)),
               "onset_hiss_ms": hiss_frames * 10, "sound_before_voicing_ms": voiced_ms,
               "burst_db": initial_burst_db(a, pid), "trailing": trailing(a, phonemes)}
        flags = []
        if not 0.4 <= duration <= 1.6:
            flags.append("duration")
        if abs(row["lufs"] + 16) > 1:
            flags.append("loudness")
        if hiss_frames * 10 > fix_onset.KEEP_MS[onset(pid)] + 10:
            flags.append("onset hiss")
        if row["burst_db"] is not None and row["burst_db"] < -40:
            flags.append("weak first stop")
        if row["trailing"]:
            flags.append("trailing hump")
        for model in ("small", "medium"):
            heard = [w.lower().strip(" .,!?-'\"") for w in row[model].replace("-", " ").split()]
            if heard != [pid]:
                flags.append(f"{model} heard other")
        row["flags"] = flags
        return row


def build_app(ids: list[str]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for pid in ids:
        text = SPELLINGS.get(pid, name(pid))
        audio, notes = make(pid, text)
        path = OUT / f"{pid}.mp3"
        duration = bw.encode(audio, path)
        print(f"{pid:11} {text!r:28} {duration:.3f} s {lufs(path):6.1f} LUFS {notes}", flush=True)


def build_variants(ids: list[str], out: Path, only: list[str]) -> None:
    out.mkdir(parents=True, exist_ok=True)
    checker = Checker(ids)
    report_path = out / "report.json"
    report = json.loads(report_path.read_text()) if report_path.exists() else {}
    for pid in only or ids:
        rows = []
        for n, (kind, text) in enumerate(candidates(pid), 1):
            audio, notes = make(pid, text)
            path = out / f"{pid}-{n}.mp3"
            bw.encode(audio, path)
            phonemes = phonemes_of(text)
            row = {"n": n, "kind": kind, "input": text, "kokoro_phonemes": phonemes, **notes,
                   **checker.check(pid, path, phonemes)}
            row["pick"] = text == SPELLINGS.get(pid, name(pid))
            rows.append(row)
            print(pid, json.dumps(row, ensure_ascii=False), flush=True)
        report[pid] = rows
        concat([out / f"{pid}-{r['n']}.mp3" for r in rows], 1.2, out / f"variants-{pid}.mp3")
        report_path.write_text(json.dumps(report, indent=1, ensure_ascii=False))
    picks = []
    for pid in ids:
        rows = report.get(pid, [])
        pick = next((r for r in rows if r["input"] == SPELLINGS.get(pid, name(pid))), None)
        if pick:
            picks.append(out / f"{pid}-{pick['n']}.mp3")
    if len(picks) == len(ids):
        print("listen-all", concat(picks, 0.8, out / "listen-all.mp3"), "bytes")


def main() -> None:
    global bw
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--variants", type=Path, help="write candidates, checks and listening files here")
    parser.add_argument("--only", default="", help="comma-separated ids (default: see Usage)")
    parser.add_argument("--all", action="store_true", help="rebuild every app file, not only missing ones")
    parser.add_argument("--listen-all", type=Path, help="join the shipped files into this listening MP3")
    args = parser.parse_args()
    ids = read_ids()
    validate(ids)
    only = [i for i in args.only.split(",") if i]
    unknown = [i for i in only if i not in ids]
    if unknown:
        sys.exit(f"build_pokemon_names: unknown ids {unknown}")
    if args.listen_all:
        chosen = only or ids
        missing = [i for i in chosen if not (OUT / f"{i}.mp3").exists()]
        if missing:
            sys.exit(f"build_pokemon_names: missing {missing}")
        print("listen-all", concat([OUT / f"{i}.mp3" for i in chosen], 0.8, args.listen_all), "bytes")
        return
    import build_words  # loads Kokoro (model files next to it) and Whisper small.en

    bw = build_words
    if args.variants:
        build_variants(ids, args.variants, only)
    else:
        build_app(only or [i for i in ids if args.all or not (OUT / f"{i}.mp3").exists()])


if __name__ == "__main__":
    main()
