"""Build the original-language word data for the "Aα Words" feature.

    python -I -X utf8 tools/build_words.py <bsb_tables.tsv> <HebrewStrong.xml> <TBESG.txt> [data dir, default: data]

Sources (all free):
  bsb_tables.tsv    BSB Translation Tables, https://berean.bible/downloads.htm — public domain (CC0).
                    One row per Hebrew/Greek word, in English order, with the English it became.
  HebrewStrong.xml  Strong's Hebrew Dictionary from the Open Scriptures Hebrew Bible Project,
                    https://github.com/openscriptures/HebrewLexicon — Strong's text is public domain;
                    the XML is CC BY 4.0 (credit "Open Scriptures Hebrew Bible Project").
  TBESG.txt         STEPBible Brief lexicon of Extended Strong's for Greek (Abbott-Smith based),
                    https://github.com/STEPBible/STEPBible-Data — CC BY 4.0 (credit Tyndale House / STEPBible.org).
  (The STEPBible Hebrew file is NOT used: its definitions come from Online Bible's Abridged BDB, which
   asks for permission before use.)

Output (old files are removed first, so nothing stale is left behind):
  data/words/<BOOK>/<chapter>.json  {"w": [[lang, strongs, original, translit, parsing], ...],
                                      "v": [ [start, length, wordIndex, ...] per verse ]}
        Offsets point into the verse text in data/bsb/<BOOK>.json; the app keeps its own text and only
        makes located words tappable. Matches must sit on word boundaries.
  data/lex/<H|G><n // CHUNK>.json    {strongs: [part of speech, gloss, definition]}
  data/lex/meta.json                 {"chunk": CHUNK}  — the app reads the chunk size from here
Changes made to the lexicon data (recorded here and in the app's credits, as CC BY asks):
  definitions are converted to plain text and cut to MAX_DEF characters; for Greek, one main sense is kept
  per Strong's number (the one whose gloss best matches the BSB's English for that number).
Then run tools/stamp.py, which versions every generated file.
"""
import csv
import html
import json
import re
import shutil
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

CHUNK = 50          # Strong's numbers per lexicon file: a tap downloads one small file
MAX_DEF = 1400      # characters of definition kept
MAX_MISSES = 200    # fail the build if more phrases than this can't be located in the text
NS = {"h": "http://openscriptures.github.com/morphhb/namespace"}

# Greek (Robinson codes, as used by STEPBible) and Hebrew (Strong's/OSHB codes) parts of speech.
GREEK_POS = {
    "V": "verb", "N": "noun", "A": "adjective", "ADV": "adverb", "PREP": "preposition", "CONJ": "conjunction",
    "INJ": "interjection", "PRT": "particle", "COND": "conditional particle", "T": "article",
    "D": "demonstrative pronoun", "P": "personal pronoun", "R": "relative pronoun", "I": "interrogative pronoun",
    "X": "indefinite pronoun", "F": "reflexive pronoun", "S": "possessive pronoun", "K": "correlative pronoun",
    "Q": "correlative pronoun", "C": "reciprocal pronoun",
}
HEBREW_POS = {
    "n": "noun", "v": "verb", "a": "adjective", "adv": "adverb", "prep": "preposition", "conj": "conjunction",
    "inj": "interjection", "prt": "particle", "d": "demonstrative", "p": "pronoun", "i": "interrogative",
    "r": "relative particle", "dp": "demonstrative particle",
}
NAME_KIND = {"P": "person", "L": "place", "PG": "people group", "LG": "place", "T": "title"}


# ---------- Text clean-up ----------
def clean_original(word):
    """Hebrew as a reader expects it: drop cantillation (U+0591–U+05AF), paseq (׀), sof pasuq (׃)
    and the paragraph markers ס / פ that follow a verse end. Vowel points stay."""
    w = re.sub(r"[֑-֯׀׆]", "", word)  # also the rare inverted nun ׆ (Num 10, Ps 107)
    w = re.sub(r"׃\s*[ספ]?\s*$", "", w)    # ׃ס  ׃פ  ׃
    w = re.sub(r"\s+[ספ]\s*$", "", w)            # trailing " פ" / " ס"
    return unicodedata.normalize("NFC", w.strip())


def plain(text):
    t = re.sub(r"<ref='[^']*'>(.*?)</ref>", r"\1", text)
    t = re.sub(r"<br\s*/?>", "\n", t, flags=re.I)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t)
    t = re.sub(r"__\d+\.\s*", "", t)                        # STEPBible indent markers
    t = re.sub(r"[ \t]+", " ", t)
    t = "\n".join(line.strip() for line in t.split("\n") if line.strip())
    t = t.lstrip(": ").strip()
    return t if len(t) <= MAX_DEF else t[:MAX_DEF].rsplit(" ", 1)[0] + "…"


# ---------- Greek lexicon (STEPBible TBESG) ----------
def greek_pos(code):
    """'G:V' -> 'Greek verb', 'G:P-1' -> 'Greek personal pronoun', 'N:N-M-P' -> 'name (person)'."""
    code = code.split("/")[0].split("+")[0].strip()
    if ":" not in code:
        return ""
    lang, rest = code.split(":", 1)
    if lang == "N":
        kind = rest.split("-")[-1]
        return f"name ({NAME_KIND[kind]})" if kind in NAME_KIND else "name"
    word = GREEK_POS.get(rest.split("-")[0].upper(), "")
    lang_name = {"G": "Greek", "H": "Hebrew", "A": "Aramaic"}.get(lang, "")
    return f"{lang_name} {word}" if word else ""


def build_greek(path, english):
    """english[n] = Counter of lowercased English words the BSB uses for Greek number n.
    Among each number's main rows (not '= a Name of' etc.), keep the sense whose gloss best matches."""
    rows = defaultdict(list)
    for line in open(path, encoding="utf-8"):
        m = re.match(r"^G(\d{4})\t", line)
        if not m:
            continue
        f = line.rstrip("\n").split("\t")
        main = re.fullmatch(r"G\d{4}[A-Z]? =", f[1].strip()) is not None
        rows[int(m.group(1))].append((main, f))
    entries = {}
    for n, candidates in rows.items():
        mains = [f for main, f in candidates if main] or [f for _, f in candidates]
        words = english.get(n, Counter())

        def score(f):
            return sum(words[w] for w in re.findall(r"[a-z]+", f[6].lower()))
        best = max(mains, key=score) if words else mains[0]
        entries[n] = [greek_pos(best[5].strip()), best[6].strip(), plain(best[7])]
    return entries


# ---------- Hebrew lexicon (Strong's, Open Scriptures) ----------
def hebrew_pos(code, lang):
    first = (code or "").split()[0] if code else ""
    lang_name = "Aramaic" if lang == "arc" else "Hebrew"
    if first.startswith("n-pr") or first == "np":
        return "name (place)" if "loc" in first else "name (person)" if first in ("n-pr-m", "n-pr-f") else "name"
    word = HEBREW_POS.get(first.split("-")[0], "")
    return f"{lang_name} {word}" if word else lang_name


def node_text(el):
    """Text of an XML element; <w src="H433">433</w> cross-references become 'H433'."""
    if el is None:
        return ""
    parts = [el.text or ""]
    for child in el:
        tag = child.tag.split("}")[1]
        inner = node_text(child)
        parts.append(child.get("src", inner) if tag == "w" and child.get("src") else inner)
        parts.append(child.tail or "")
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def build_hebrew(path):
    entries = {}
    for e in ET.parse(path).getroot().findall("h:entry", NS):
        n = int(e.get("id")[1:])
        w = e.find("h:w", NS)
        meaning = e.find("h:meaning", NS)
        usage = node_text(e.find("h:usage", NS))
        defs = list(dict.fromkeys(node_text(d) for d in meaning.findall("h:def", NS))) if meaning is not None else []
        gloss = ", ".join(defs[:5]) or usage.split(",")[0].strip(" .×")
        definition = " ".join(filter(None, [node_text(e.find("h:source", NS)), node_text(meaning)]))
        if usage:
            definition += f"\nKJV: {usage}"
        entries[n] = [hebrew_pos(w.get("pos") if w is not None else "", w.get("{http://www.w3.org/XML/1998/namespace}lang") if w is not None else ""),
                      gloss, plain(definition)]
    return entries


def write_lexicon(entries, prefix, out_dir):
    chunks = defaultdict(dict)
    for n, e in entries.items():
        chunks[n // CHUNK][n] = e
    for c, items in chunks.items():
        (out_dir / f"{prefix}{c}.json").write_text(json.dumps(items, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return len(chunks)


# ---------- Words located in the verse text ----------
def phrase_variants(english):
    """The tables mark added words [like this], printed-but-moved words {like this}, and untranslated
    words with '. . .' or 'vvv'. Try the phrase with the braced words, then without."""
    e = english.strip().replace("[", "").replace("]", "").replace(". . .", "").replace("vvv", "")
    e = re.sub(r"<[^>]+>", " ", e)
    e = re.sub(r"\s+([,.;:!?])", r"\1", e)                  # 'Nevertheless , the' -> 'Nevertheless, the'
    full = re.sub(r"\s+", " ", e.replace("{", "").replace("}", "")).strip()
    bare = re.sub(r"\s+", " ", re.sub(r"\{[^}]*\}", "", e)).strip()
    return [v for v in dict.fromkeys([full, bare]) if v and v != "-" and any(ch.isalnum() for ch in v)]


def find_on_boundary(verse, phrase, start):
    """First occurrence at or after `start` that doesn't begin or end inside a word ('or' never inside 'for')."""
    i = verse.find(phrase, start)
    while i >= 0:
        end = i + len(phrase)
        before_ok = i == 0 or not verse[i - 1].isalnum()
        after_ok = end == len(verse) or not verse[end].isalnum()
        if before_ok and after_ok:
            return i
        i = verse.find(phrase, i + 1)
    return -1


def build_words(tables, data_dir):
    books = json.loads((data_dir / "books.json").read_text(encoding="utf-8"))
    name_to_id = {b["name"]: b["id"] for b in books}
    name_to_id["Psalm"] = "PSA"
    text = {b["id"]: json.loads((data_dir / "bsb" / f"{b['id']}.json").read_text(encoding="utf-8")) for b in books}
    out = {b["id"]: [{"w": [], "index": {}, "v": [[] for _ in ch]} for ch in text[b["id"]]] for b in books}
    english = {"H": defaultdict(Counter), "G": defaultdict(Counter)}

    csv.field_size_limit(10 ** 9)
    rows = csv.reader(open(tables, encoding="utf-8-sig", newline=""), delimiter="\t")
    header = next(rows)
    col = {name: i for i, name in enumerate(h.strip() for h in header)}
    for needed in ("VerseId", "BSB version", "Str Heb", "Str Grk", "Translit"):
        if needed not in col:
            sys.exit(f"bsb_tables.tsv has no '{needed}' column; the file layout changed")
    vid, eng = col["VerseId"], col["BSB version"]
    str_h, str_g, translit = col["Str Heb"], col["Str Grk"], col["Translit"]
    word_col, parsing = 5, 8     # 'WLC / Nestle Base' and the first (short) 'Parsing' column

    book = verse = segs = chapter = None
    cursor = found = missed = 0
    for r in rows:
        r += [""] * (len(header) - len(r))
        if r[vid].strip():
            m = re.match(r"^(.*) (\d+):(\d+)$", r[vid].strip())
            if m.group(1) not in name_to_id:
                sys.exit(f"Unknown book name in the tables: {m.group(1)!r}")
            book, c, v = name_to_id[m.group(1)], int(m.group(2)), int(m.group(3))
            ch = text[book][c - 1] if c <= len(text[book]) else []
            verse = ch[v - 1] if v <= len(ch) else None
            chapter = out[book][c - 1] if c <= len(out[book]) else None
            segs = chapter["v"][v - 1] if verse is not None else None
            cursor = 0
        strongs = (r[str_h] or r[str_g]).strip()
        if verse is None or not strongs.isdigit():
            continue
        variants = phrase_variants(r[eng])
        if not variants:
            continue
        lang = "H" if r[str_h].strip() else "G"
        for e in variants:
            english[lang][int(strongs)].update(re.findall(r"[a-z]+", e.lower()))
        hit = None
        for e in variants:
            i = find_on_boundary(verse, e, cursor)
            if i < 0:
                i = find_on_boundary(verse, e, 0)     # reordered words: look from the start of the verse
            if i >= 0:
                hit = (i, len(e))
                break
        if not hit:
            missed += 1
            continue
        found += 1
        cursor = hit[0] + hit[1]
        entry = (lang, int(strongs), clean_original(r[word_col]), r[translit].strip(), r[parsing].strip())
        idx = chapter["index"].setdefault(entry, len(chapter["w"]))
        if idx == len(chapter["w"]):
            chapter["w"].append(list(entry))
        segs.extend([hit[0], hit[1], idx])

    for b, chapters in out.items():
        folder = data_dir / "words" / b
        folder.mkdir(parents=True, exist_ok=True)
        for n, d in enumerate(chapters, 1):
            (folder / f"{n}.json").write_text(json.dumps({"w": d["w"], "v": d["v"]}, ensure_ascii=False,
                                                         separators=(",", ":")), encoding="utf-8")
    used = {(lang, n) for chapters in out.values() for d in chapters for (lang, n, *_rest) in d["w"]}
    return found, missed, english, used


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    tables, hebrew_xml, tbesg = (Path(p) for p in sys.argv[1:4])
    data_dir = Path(sys.argv[4] if len(sys.argv) > 4 else "data")
    # Verse text must be plain BMP characters so Python and JavaScript string offsets agree.
    for f in (data_dir / "bsb").glob("*.json"):
        if any(ord(ch) > 0xFFFF for ch in f.read_text(encoding="utf-8")):
            sys.exit(f"{f.name} has characters outside the BMP; offsets would not match JavaScript")
    for d in ("words", "lex"):
        shutil.rmtree(data_dir / d, ignore_errors=True)
    (data_dir / "lex").mkdir(parents=True)

    found, missed, english, used = build_words(tables, data_dir)
    if missed > MAX_MISSES:
        sys.exit(f"{missed} phrases couldn't be located in the BSB text (limit {MAX_MISSES}): is data/bsb the same printing as the tables?")
    hebrew = build_hebrew(hebrew_xml)
    greek = build_greek(tbesg, english["G"])
    missing = sorted(f"{lang}{n}" for lang, n in used if n not in (hebrew if lang == "H" else greek))
    if missing:
        sys.exit(f"{len(missing)} Strong's numbers used by the word data have no lexicon entry, e.g. {missing[:10]}")
    files = write_lexicon(hebrew, "H", data_dir / "lex") + write_lexicon(greek, "G", data_dir / "lex")
    (data_dir / "lex" / "meta.json").write_text(json.dumps({"chunk": CHUNK}), encoding="utf-8")
    print(f"Lexicon: {len(hebrew)} Hebrew/Aramaic (Strong's) + {len(greek)} Greek (STEPBible) entries in {files} files")
    print(f"Words located on word boundaries: {found} ({missed} not found and left untappable)")
    print("Every Strong's number used by the word data has a lexicon entry.")


if __name__ == "__main__":
    main()
