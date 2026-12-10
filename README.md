# SortMyReadings

A calm, visual research library for papers, code, videos and ideas — built to replace a
“Saved Messages” dump. Paste a link, file it by **problem** (Area › Category › Sub-category),
tag it by **method** (VLA, RL, 3DGS…), read it next to a plain notepad, and see how your
papers cite each other.

**App:** https://gholibqasobov.github.io/sortmyreadings/ · **Your data:** a private GitHub repo you own.

## What it does today

- **Paste anything** — `Ctrl+V` anywhere. arXiv (abs / pdf / html / v2 / bare id), DOIs, GitHub,
  YouTube, project pages, ResearchGate, plain text notes. Title, authors, venue, abstract,
  figures, code + stars and reference lists are fetched automatically.
- **No duplicates** — every link becomes a canonical id (`arxiv-2406.09414`, `gh-colmap-colmap`, …),
  so the same paper saved twice is recognised at once.
- **Repos and project pages find their paper** — a GitHub repo or project page that points to an
  arXiv paper is offered as an attachment (“Code ★9.3k”) instead of a separate item.
- **Inbox triage by keyboard** — `Enter` file · `1–9` pick a place · `/` find or create · `t` tags ·
  `!` must read · `a` attach · `s` skip · `d` delete. Suggestions come from similar papers you already filed.
- **Telegram import** — paste Saved Messages or upload Telegram Desktop’s `result.json`. Duplicates
  merge, the note you wrote right after a link stays with it, “MUST READ” is kept.
- **Library** — taxonomy tree with counts and drag-and-drop filing, area overview, tag facets,
  “Continue reading / Must read / Remember this?” panel.
- **Item page** — your summary in your own words, abstract, figures, materials, citations within your
  library (“builds on” / “built upon by”), commit history of the item.
- **Notes** — a quiet, gedit-like plain-text editor (Markdown), `[[` to link another paper.
- **Read** — the PDF next to your notes (custom reader with highlights coming next).
- Light & dark themes, installable app with an Android share target, works offline.

## Your data

Everything lives in a private repo as plain files (Obsidian-compatible):

```
library.yaml  taxonomy.yaml  tags.yaml
items/<id>/item.md            metadata in front matter, your summary as the body
items/<id>/notes.md           your notes
items/<id>/refs.json          the paper's reference list (for citation links)
items/<id>/annotations.json   highlights / ink / figure snips (reader)
items/<id>/assets/            images you paste or snip
```

Every change is one atomic commit with a readable message, so GitHub keeps the full history.
Edits from several tabs/devices are merged, not overwritten.

## Set up (2 minutes)

1. Create an **empty private** repository, e.g. `readings-library`.
2. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new):
   *Only select repositories* → that repo → *Contents: Read and write*.
3. Open the app, paste `owner/readings-library` and the token. The app initialises the repo.

The token is kept only in your browser (or only for the session) and the page may only talk to
api.github.com and the paper-metadata services it needs (enforced by a Content-Security-Policy).
Optional: an [OpenAlex key](https://openalex.org/settings/api) in Settings for better venues and references.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173 — use “Open the demo” to try without GitHub
npm test           # core unit tests
npm run typecheck
npm run build
```

`packages/core` holds everything that isn’t UI: schema, link canonicalisation, metadata resolvers,
the GitHub store + sync engine, Telegram parser, citation graph and search. `apps/web` is the
React app. Pushing to `main` deploys to GitHub Pages (repo Settings → Pages → Source: GitHub Actions).

## Roadmap

- **Reader + notes** — pdf.js reader, highlights linked both ways to notes, quote-to-notes, figure snips, ink.
- **Atlas** — floating citation graph (papers joined by ropes, grouped by area) and an area map.
- **Capture everywhere** — Chrome / Firefox extension with a “✓ saved” badge.
- **Recall** — spaced resurfacing, export to BibTeX / Markdown.
