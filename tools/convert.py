"""Convert the Berean Standard Bible plain-text file into the app's JSON data.

Input:  bsb.txt from bereanbible.com. One verse per line, "Genesis 1:1<TAB>In the beginning ...",
        after a few header lines (those are skipped).
Output: data/books.json            [{"id": "GEN", "name": "Genesis", "chapters": 50}, ...]
        data/bsb/<ID>.json         [[verse1, verse2, ...], [chapter 2 ...], ...]
        Verses the BSB leaves out are written as null so verse numbers stay correct.

Usage:  python -I tools/convert.py <path to bsb.txt> [output dir, default: data]
"""
import json
import re
import sys
from pathlib import Path

BOOKS = [
    ("GEN", "Genesis"), ("EXO", "Exodus"), ("LEV", "Leviticus"), ("NUM", "Numbers"),
    ("DEU", "Deuteronomy"), ("JOS", "Joshua"), ("JDG", "Judges"), ("RUT", "Ruth"),
    ("1SA", "1 Samuel"), ("2SA", "2 Samuel"), ("1KI", "1 Kings"), ("2KI", "2 Kings"),
    ("1CH", "1 Chronicles"), ("2CH", "2 Chronicles"), ("EZR", "Ezra"), ("NEH", "Nehemiah"),
    ("EST", "Esther"), ("JOB", "Job"), ("PSA", "Psalms"), ("PRO", "Proverbs"),
    ("ECC", "Ecclesiastes"), ("SNG", "Song of Solomon"), ("ISA", "Isaiah"), ("JER", "Jeremiah"),
    ("LAM", "Lamentations"), ("EZK", "Ezekiel"), ("DAN", "Daniel"), ("HOS", "Hosea"),
    ("JOL", "Joel"), ("AMO", "Amos"), ("OBA", "Obadiah"), ("JON", "Jonah"),
    ("MIC", "Micah"), ("NAM", "Nahum"), ("HAB", "Habakkuk"), ("ZEP", "Zephaniah"),
    ("HAG", "Haggai"), ("ZEC", "Zechariah"), ("MAL", "Malachi"), ("MAT", "Matthew"),
    ("MRK", "Mark"), ("LUK", "Luke"), ("JHN", "John"), ("ACT", "Acts"),
    ("ROM", "Romans"), ("1CO", "1 Corinthians"), ("2CO", "2 Corinthians"), ("GAL", "Galatians"),
    ("EPH", "Ephesians"), ("PHP", "Philippians"), ("COL", "Colossians"), ("1TH", "1 Thessalonians"),
    ("2TH", "2 Thessalonians"), ("1TI", "1 Timothy"), ("2TI", "2 Timothy"), ("TIT", "Titus"),
    ("PHM", "Philemon"), ("HEB", "Hebrews"), ("JAS", "James"), ("1PE", "1 Peter"),
    ("2PE", "2 Peter"), ("1JN", "1 John"), ("2JN", "2 John"), ("3JN", "3 John"),
    ("JUD", "Jude"), ("REV", "Revelation"),
]


def norm(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


NAME_TO_ID = {norm(name): book_id for book_id, name in BOOKS}
NAME_TO_ID.update({"psalm": "PSA", "songofsongs": "SNG"})

LINE = re.compile(r"^(.+?)\s+(\d+):(\d+)\t(.+)$")


def convert(src, out_dir):
    verses = {}  # book_id -> {chapter -> {verse -> text}}
    unknown = set()
    for line in src.read_text(encoding="utf-8-sig").splitlines():
        m = LINE.match(line.strip())
        if not m:
            continue  # header or blank line
        name, chapter, verse, text = m.groups()
        book_id = NAME_TO_ID.get(norm(name))
        if not book_id:
            unknown.add(name)
            continue
        verses.setdefault(book_id, {}).setdefault(int(chapter), {})[int(verse)] = text.strip()

    if unknown:
        sys.exit(f"Unrecognised book names: {sorted(unknown)}")
    missing = [name for book_id, name in BOOKS if book_id not in verses]
    if missing:
        sys.exit(f"No verses found for: {missing}")

    (out_dir / "bsb").mkdir(parents=True, exist_ok=True)
    index, total, gaps = [], 0, []
    for book_id, name in BOOKS:
        chapters = verses[book_id]
        data = []
        for c in range(1, max(chapters) + 1):
            ch = chapters.get(c, {})
            row = [ch.get(v) for v in range(1, (max(ch) if ch else 0) + 1)]
            gaps += [f"{name} {c}:{v}" for v, t in enumerate(row, 1) if t is None]
            total += sum(t is not None for t in row)
            data.append(row)
        (out_dir / "bsb" / f"{book_id}.json").write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        index.append({"id": book_id, "name": name, "chapters": len(data)})

    (out_dir / "books.json").write_text(json.dumps(index, indent=1), encoding="utf-8")
    print(f"Wrote {len(index)} books, {total} verses to {out_dir}")
    print(f"{len(gaps)} verse numbers left empty (omitted by the BSB): {', '.join(gaps[:20])}"
          + (" ..." if len(gaps) > 20 else ""))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    convert(Path(sys.argv[1]), Path(sys.argv[2] if len(sys.argv) > 2 else "data"))
