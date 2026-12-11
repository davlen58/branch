# Branch

> “I am the vine and you are the branches. The one who remains in Me, and I in him, will bear much fruit.
> For apart from Me you can do nothing.” John 15:5 (BSB)

Branch is a free Bible app you open from a link. Swipe through Scripture one verse at a time, explore passages
by topic, follow a short reading plan, keep a daily streak, and tap any word to see the Hebrew or Greek behind it.

- **Free, no accounts, no ads, no tracking.** Everything you save stays on your phone.
- **Works offline.** Books are saved as you read them, or all at once from Settings.
- **Install it** from your browser: on iPhone, Safari → Share → “Add to Home Screen”; on Android, Chrome → ⋮ →
  “Install app”.

**Open it:** https://davlen58.github.io/branch/

Found a problem or have an idea? Please [open an issue](https://github.com/davlen58/branch/issues).

## How it's built

Plain HTML, CSS and JavaScript modules, with no build step and no dependencies. A service worker (`sw.js`)
keeps the app and the Bible available offline. All data is static JSON in `data/`.

```
index.html, css/, js/     the app
sw.js                     offline support
data/bsb/                 Bible text, one file per book
data/words/, data/lex/    original-language word links and definitions
data/topics.json          topics and passages
tools/                    scripts that build data/ from the sources below
```

To run it locally, serve the folder (for example `python -m http.server 8080`) and open http://localhost:8080.

## Updating and publishing

Before each deploy, run:

```
python -I tools/stamp.py
```

It stamps a content version into each data file's URL and into `sw.js`, so installed copies fetch only what
changed. Then push to the branch GitHub Pages serves.

## Rebuilding the data

The source files aren't kept in this repository. Download them, then run:

```
python -I tools/convert.py <bsb.txt>
python -I tools/build_topics.py <NavesTopicalDictionary.csv>
python -I -X utf8 tools/build_words.py <bsb_tables.tsv> <HebrewStrong.xml> <TBESG.txt>
python -I tools/make_icons.py
python -I tools/stamp.py
```

## Credits and licenses

- **Scripture:** Berean Standard Bible (BSB) and the BSB Translation Tables, dedicated to the public domain
  ([bereanbible.com](https://bereanbible.com)).
- **Topics:** Nave's Topical Bible (Orville J. Nave, 1896), data from
  [BradyStephenson/bible-data](https://github.com/BradyStephenson/bible-data),
  licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Topics were selected and filtered for Branch.
- **Hebrew definitions:** Strong's Hebrew Dictionary (public domain), XML by the
  [Open Scriptures Hebrew Bible Project](https://github.com/openscriptures/HebrewLexicon),
  licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Greek definitions:** Abbott-Smith, via the STEPBible Brief lexicon (TBESG) by Tyndale House, Cambridge, and
  [STEPBible.org](https://www.stepbible.org), from [STEPBible-Data](https://github.com/STEPBible/STEPBible-Data),
  licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Changes to the lexicons: converted to plain text, shortened for display, and one main Greek sense kept per word.
