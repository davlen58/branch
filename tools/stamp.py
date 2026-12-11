"""Stamp version numbers into the app before each deploy. Run from the project folder:

    python -I tools/stamp.py

1. Each Bible book in data/bsb/ gets a short content hash, written into data/books.json as "v".
   Its original-language word files (data/words/<ID>/) get one too, written as "wv".
   The app requests data/bsb/<ID>.json?v=<hash> and data/words/<ID>/<c>.json?v=<wv>, so a corrected
   book is fetched fresh while unchanged books stay in phones' offline storage.
2. data/lex/index.json lists a hash per dictionary chunk (data/lex/H0.json, G3.json, ...), so only the
   chunks that changed are fetched again after a rebuild.
3. SHELL_VERSION in sw.js becomes a hash of every file in its SHELL list (including books.json and
   data/lex/index.json). Any change to the app or its data changes sw.js, which is how browsers
   notice an update.

Running it twice without changes produces the same result: files are only written when their contents
change, and always with "\n" line endings (so Windows checkouts don't churn).
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def short_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:10]


def hash_files(files) -> str:
    digest = hashlib.sha256()
    for p in sorted(files):
        digest.update(p.relative_to(ROOT).as_posix().encode())
        digest.update(p.read_bytes())
    return digest.hexdigest()[:10]


def write_if_changed(path: Path, text: str) -> bool:
    if path.is_file() and path.read_bytes() == text.encode("utf-8"):
        return False
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    return True


def stamp_books():
    path = ROOT / "data" / "books.json"
    books = json.loads(path.read_text(encoding="utf-8"))
    with_words = 0
    for b in books:
        b["v"] = short_hash((ROOT / "data" / "bsb" / f"{b['id']}.json").read_bytes())
        words = sorted((ROOT / "data" / "words" / b["id"]).glob("*.json"))
        if words:
            b["wv"] = hash_files(words)
            with_words += 1
        else:
            b.pop("wv", None)
    write_if_changed(path, json.dumps(books, indent=1) + "\n")
    return len(books), with_words


def stamp_lex():
    lex = ROOT / "data" / "lex"
    meta = lex / "meta.json"
    if not meta.is_file():
        sys.exit("data/lex/meta.json is missing: run tools/build_words.py first")
    chunk = json.loads(meta.read_text(encoding="utf-8"))["chunk"]
    chunks = sorted(p for p in lex.glob("*.json") if re.fullmatch(r"[HG]\d+\.json", p.name))
    index = {"chunk": chunk, "v": {p.stem: short_hash(p.read_bytes()) for p in chunks}}
    write_if_changed(lex / "index.json", json.dumps(index, separators=(",", ":")) + "\n")
    return len(chunks)


def stamp_sw():
    path = ROOT / "sw.js"
    sw = path.read_text(encoding="utf-8")
    shell = re.search(r"const SHELL = \[(.*?)\];", sw, re.S)
    if not shell:
        sys.exit("Couldn't find the SHELL list in sw.js")
    files = [f for f in re.findall(r"'([^']+)'", shell.group(1)) if f != "./"]
    missing = [f for f in files if not (ROOT / f).is_file()]
    if missing:
        sys.exit(f"Files listed in sw.js SHELL don't exist (the service worker would fail to install): {missing}")
    # index.html is served for './' but isn't listed by that name; include it so page changes update too.
    version = f"shell-{hash_files([ROOT / f for f in files] + [ROOT / 'index.html'])}"
    new_sw, n = re.subn(r"const SHELL_VERSION = '[^']*';", f"const SHELL_VERSION = '{version}';", sw)
    if n != 1:
        sys.exit("Couldn't find SHELL_VERSION in sw.js")
    write_if_changed(path, new_sw)
    return version, len(files)


if __name__ == "__main__":
    count, with_words = stamp_books()
    chunks = stamp_lex()                      # before stamp_sw: books.json and lex/index.json are app files
    version, files = stamp_sw()
    print(f"Stamped {count} books ({with_words} with word data), {chunks} dictionary chunks "
          f"and {files} app files: SHELL_VERSION = {version}")
