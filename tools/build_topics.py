"""Build data/topics.json (the "Explore by topic" row) from Nave's Topical Bible.

Source: NavesTopicalDictionary.csv from https://github.com/BradyStephenson/bible-data
        (CC BY 4.0, credited in the app's Settings). Columns: section, subject, entry.
        Each entry holds subtopic lines such as
          "-General scriptures concerning PSA 9:18; 16:9; 33:18,22; PRO 10:28"
        Lines in CAPITALS start a section (e.g. "-OF SAINTS"); mixed-case lines belong to the last section.

Output: data/topics.json  [{"id", "name", "icon", "phrase", "ref", "passages": [["PSA", 9, 18, 9, 18], ...]}, ...]
        Each passage is a range exactly as Nave cites it: [book, chapter, verse, end chapter, end verse].

Usage:  python -I tools/build_topics.py <path to NavesTopicalDictionary.csv> [data dir, default: data]
"""
import csv
import json
import re
import sys
from pathlib import Path

# The topics shown in the app, in display order.
#   name:     the word on the card
#   subject:  Nave's topic
#   include:  subtopic headings or sections to use (case-insensitive prefix match); None = every line
#   icon:     key in js/icons.js
#   featured: the topic's key verse; it becomes the topic's first passage
#   phrase:   a few words from that verse for the card (must appear in the BSB text, any case)
TOPICS = [
    {"name": "Hope", "subject": "HOPE", "include": ["General scriptures"], "icon": "anchor", "featured": "ROM 15:13", "phrase": "the God of hope"},
    {"name": "Peace", "subject": "PEACE", "include": ["SPIRITUAL"], "icon": "olive", "featured": "JHN 14:27", "phrase": "My peace I give to you"},
    {"name": "Worry", "subject": "CARE", "include": ["REMEDY FOR"], "icon": "lily", "featured": "1PE 5:7", "phrase": "He cares for you"},
    {"name": "Hard times", "subject": "AFFLICTIONS AND ADVERSITIES", "include": ["OF SAINTS"], "icon": "storm", "featured": "2CO 4:17", "phrase": "light and momentary affliction"},
    {"name": "Faith", "subject": "FAITH", "include": ["General scriptures", "ENJOINED"], "icon": "mountain", "featured": "HEB 11:1", "phrase": "the assurance of what we hope for"},
    {"name": "Love", "subject": "LOVE", "include": ["OF MAN FOR GOD", "0F MAN FOR JESUS", "OF MAN FOR MAN"], "icon": "heart", "featured": "JHN 13:34", "phrase": "Love one another"},
    {"name": "Joy", "subject": "JOY", "include": ["Attributed to God", "In heaven", "UNCLASSIFIED"], "icon": "sun", "featured": "PSA 16:11", "phrase": "joy in Your presence"},
    {"name": "Forgiveness", "subject": "FORGIVENESS", "include": None, "icon": "healcross", "featured": "EPH 4:32", "phrase": "forgiving each other"},
    {"name": "Prayer", "subject": "PRAYER", "include": None, "icon": "candle", "featured": "PHP 4:6", "phrase": "Be anxious for nothing"},
    {"name": "Praise", "subject": "PRAISE", "include": ["UNCLASSIFIED", "IN HEAVEN"], "icon": "music", "featured": "PSA 150:6", "phrase": "Let everything that has breath"},
    {"name": "Thanks", "subject": "THANKFULNESS", "include": None, "icon": "cup", "featured": "1TH 5:18", "phrase": "Give thanks in every circumstance"},
    {"name": "Wisdom", "subject": "WISDOM", "include": ["SPIRITUAL, FROM GOD", "UNCLASSIFIED", "PRAYER FOR SPIRITUAL"], "icon": "book", "featured": "JAS 1:5", "phrase": "ask God, who gives generously"},
    {"name": "Courage", "subject": "COURAGE", "include": None, "icon": "fortress", "featured": "JOS 1:9", "phrase": "Be strong and courageous"},
    {"name": "Patience", "subject": "PATIENCE", "include": ["General scriptures"], "icon": "hourglass", "featured": "ROM 12:12", "phrase": "patient in affliction"},
    {"name": "Humility", "subject": "HUMILITY", "include": ["General scriptures", "EXEMPLIFIED"], "icon": "sprout", "featured": "PHP 2:3", "phrase": "in humility consider others"},
    {"name": "Kindness", "subject": "KINDNESS", "include": ["General scriptures"], "icon": "handheart", "featured": "COL 3:12", "phrase": "compassion, kindness, humility"},
    {"name": "Friendship", "subject": "FRIENDSHIP", "include": None, "icon": "friends", "featured": "PRO 17:17", "phrase": "A friend loves at all times"},
    {"name": "Heaven", "subject": "HEAVEN", "include": ["THE FUTURE DWELLING PLACE", "UNCLASSIFIED"], "icon": "crown", "featured": "REV 21:4", "phrase": "He will wipe away every tear"},
]

CODE_FIX = {"1JHN": "1JN"}           # spelling variants in the CSV -> the app's book IDs
BOOK = r"[1-3]?[A-Z]{2,4}"
# Candidate start of a reference list, e.g. "PSA 9". A lookahead, so overlapping candidates are all found:
# in "RELATING TO 2KI 2:11" the first candidate "TO 2" isn't a book, and the real one, "2KI 2", starts inside it.
FIRST_REF = re.compile(rf"\b(?=({BOOK}) \d+)")
WHOLE = -1                           # "to the end of the chapter" (a whole-chapter reference)


def parse_refs(text, known):
    """Nave's references -> ranges (book, chapter, verse, end_chapter, end_verse), exactly as cited.
    'PSA 9:18; 33:18,22; ROM 5:2-5; JHN 15:18-16:4; RUT 1'
      -> PSA 9:18-9:18, PSA 33:18, PSA 33:22, ROM 5:2-5:5, JHN 15:18-16:4, RUT 1:1-1:end"""
    out, book = [], None
    for token in text.split(";"):
        token = token.strip()
        m = re.match(rf"^(?:({BOOK})\s+)?(\d+)(?::([\d,:\- ]+))?", token)
        if not m:
            continue
        if m.group(1):
            book = CODE_FIX.get(m.group(1), m.group(1))
        if book not in known:
            continue
        chapter = int(m.group(2))
        if not m.group(3):
            out.append((book, chapter, 1, chapter, WHOLE))      # whole chapter
            continue
        for part in m.group(3).split(","):
            r = re.match(r"\s*(\d+)(?:\s*-\s*(\d+)(?::(\d+))?)?", part)
            if not r:
                continue
            v = int(r.group(1))
            if r.group(3):                                     # 15:18-16:4
                out.append((book, chapter, v, int(r.group(2)), int(r.group(3))))
            elif r.group(2):                                   # 5:2-5
                out.append((book, chapter, v, chapter, int(r.group(2))))
            else:                                              # 9:18
                out.append((book, chapter, v, chapter, v))
    return out


def lines_for(entry, include, known):
    """Subtopic lines of a Nave's entry that the include rule selects, without 'See ...' pointers.
    The references start at the first real book code: capitalised heading words before a numbered book
    ("...RELATING TO 2KI 2:11") are not mistaken for one."""
    section = ""
    for raw in entry.splitlines():
        line = raw.strip().lstrip("-").strip()
        if not line or line.lower().startswith("see ") or line.lower().startswith("also see"):
            continue
        ref_at = next((m for m in FIRST_REF.finditer(line) if CODE_FIX.get(m.group(1), m.group(1)) in known), None)
        heading = (line[:ref_at.start()] if ref_at else line).strip()
        if heading and heading == heading.upper() and any(c.isalpha() for c in heading):
            section = heading                         # e.g. "OF SAINTS", "SPIRITUAL"
        wanted = include is None or any(
            heading.lower().startswith(p.lower()) or section.lower().startswith(p.lower()) for p in include)
        if wanted and ref_at:
            yield line[ref_at.start():]


def card_phrase(topic, verse):
    """The topic's card phrase, exactly as the BSB words it (so the card never misquotes Scripture)."""
    i = verse.lower().find(topic["phrase"].lower())
    if i < 0:
        sys.exit(f"Phrase {topic['phrase']!r} for {topic['name']} is not in {topic['featured']}: {verse}")
    phrase = verse[i:i + len(topic["phrase"])]
    return phrase[0].upper() + phrase[1:]


def build(src, data_dir):
    entries = {r["subject"]: r["entry"] for r in csv.DictReader(src.open(encoding="utf-8-sig", newline=""))}
    books = {b["id"]: b for b in json.loads((data_dir / "books.json").read_text(encoding="utf-8"))}
    text = {bid: json.loads((data_dir / "bsb" / f"{bid}.json").read_text(encoding="utf-8")) for bid in books}

    def exists(b, c, v):
        ch = text[b][c - 1] if 0 < c <= len(text[b]) else None
        return ch is not None and 0 < v <= len(ch) and ch[v - 1] is not None

    result = []
    for t in TOPICS:
        if t["subject"] not in entries:
            sys.exit(f"Nave's has no topic {t['subject']!r}")
        passages, dropped = [], 0
        for line in lines_for(entries[t["subject"]], t["include"], books):
            for b, c, v, c2, v2 in parse_refs(line, books):
                if not exists(b, c, v):
                    dropped += 1
                    continue
                c2 = min(c2, len(text[b]))
                if v2 == WHOLE or v2 > len(text[b][c2 - 1]):
                    v2 = len(text[b][c2 - 1])
                rng = [b, c, v, c2, v2]
                last = passages[-1] if passages else None
                # Same verses cited twice, or a range that overlaps/touches the previous one: join them.
                if last and last[0] == b and (c, v) <= (last[3], last[4] + 1) and (c, v) >= (last[1], last[2]):
                    if (c2, v2) > (last[3], last[4]):
                        last[3], last[4] = c2, v2
                    continue
                passages.append(rng)
        # Remove exact duplicates last, AFTER merging: joining ranges can turn one passage into an exact
        # copy of an earlier one (e.g. Psalm 22:1 + 22:2 becoming a second Psalm 22:1-2).
        passages = [p for i, p in enumerate(passages) if p not in passages[:i]]
        if not passages:
            sys.exit(f"No passages for {t['name']}; check its include rule")
        fb, fc, fv, _, _ = parse_refs(t["featured"], books)[0]
        if not exists(fb, fc, fv):
            sys.exit(f"Featured verse {t['featured']} for {t['name']} is not in the BSB")
        featured = [fb, fc, fv, fc, fv]
        passages = [featured] + [p for p in passages if p != featured]
        result.append({
            "id": t["name"].lower().replace(" ", "-"), "name": t["name"], "icon": t["icon"],
            "phrase": card_phrase(t, text[fb][fc - 1][fv - 1]), "ref": f"{books[fb]['name']} {fc}:{fv}",
            "passages": passages,
        })
        print(f"{t['name']:12} {len(passages):4} passages" + (f"  ({dropped} references not in the BSB skipped)" if dropped else ""))

    (data_dir / "topics.json").write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(result)} topics to {data_dir / 'topics.json'}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    build(Path(sys.argv[1]), Path(sys.argv[2] if len(sys.argv) > 2 else "data"))
