# SortMyReadings

A calm, visual research library for papers, code, videos and ideas — built to replace a
“Saved Messages” dump. Paste a link, file it by **problem** (Area › Category › Sub-category),
tag it with specific, described tags, read it next to a plain notepad, and see how your papers
cite each other.

Runs on your own computer, free: no hosting, no paid services. **Your data:** a private GitHub
repo you own.

## Start it

```bash
npm install        # once
npm run app        # builds and opens http://localhost:5180
```

Use **Open the demo** to try it without GitHub, or connect your data repo (below).

## What it does

- **Paste anything** — `Ctrl V` anywhere. arXiv (abs / pdf / html / v2 / bare id), DOIs, GitHub,
  YouTube, project pages, ResearchGate, plain text notes. Title, authors, venue, abstract,
  figures, code + stars and reference lists are fetched automatically.
- **No duplicates** — every link becomes a canonical id (`arxiv-2406.09414`, `gh-colmap-colmap`, …),
  so the same paper saved twice is recognised at once.
- **Repos and project pages find their paper** — a GitHub repo or project page that points to an
  arXiv paper is offered as an attachment (“Code ★9.3k”) instead of a separate item.
- **Inbox triage by keyboard** — `Enter` file · `1–9` pick a place · `/` find or create · `t` tags ·
  `!` must read · `a` attach · `s` skip · `d` delete. Suggested places and tags are pre-selected.
- **Library** — taxonomy tree with counts and drag-and-drop filing, area overview, tag facets,
  **Reading now** (what you have open, with page and progress), **Must read**, **Remember this?**
- **Item page** — your summary in your own words, abstract, figures, materials, highlights,
  citations within your library (“builds on” / “built upon by”), commit history of the item.
- **Reader** — the paper on the left, your notes on the right.
  - Select text → pick a color, or `H` highlight · `Q` quote into notes as `> text [p.4]`.
  - Click a `p.4` pill in the notes → the PDF jumps to it; click a highlight → the notes jump back.
    Hovering either side lights up the other.
  - `S` (or `Ctrl`+drag) snips a figure into your notes · `P` pen · `E` eraser · `V` select ·
    `+` `−` `0` zoom. It remembers your page.
  - arXiv PDFs open directly. For publishers that block it, drop the PDF file on the page (or
    *Use a PDF file*) — it is stored with the item.
  - YouTube videos play beside your notes; `Alt T` inserts a clickable `▶ 12:34` time.
- **Notes** — a quiet, gedit-like plain-text editor (Markdown). Paste or drop pictures, `[[` to
  link another paper.
- **Atlas** — see the whole library at once.
  - *Citations*: papers float as small sheets, grouped by area, joined by curved links; dots flow
    from a paper toward the earlier work it builds on. Bigger sheets are cited by more of your
    papers. Hover to see a paper's neighbours, click for details, double-click to open.
  - *Around it*: the papers within one or two links of any item (button on its Connections tab).
  - *Unsaved papers you keep citing*: papers cited by 2, 3 or 4+ of yours that you haven't saved,
    shown as outlines next to the papers citing them — one click adds them.
  - *Areas map*: nested circles (Area › Category › Sub-category › papers); click to zoom in.
  - Filters (area, status, tag, papers only) and forces (grouping, spacing, motion) are adjustable.
- **Browser extension** (Chrome and Firefox) — save the page you're on without opening the app.
  - Click the toolbar icon or press `Alt Shift S`: the same Add form as the app (place, tags,
    must-read, a quick note), `Enter` saves straight to your repo.
  - A green **✓** on the icon means the page is already in your library — also for a paper's
    PDF or HTML version, and for repos or project pages attached to a paper. Click it to see where
    it is filed.
  - Right-click a link → *Save link to SortMyReadings*.
  - On publisher pages it saves the paper the page names (its arXiv id or DOI); on any other page
    it keeps the page's own title, description and picture, and spots the arXiv paper a project
    page links to.
- Light & dark themes, works offline, saves locally first and syncs to GitHub.

## Your data

Everything lives in a private repo as plain files (Obsidian-compatible):

```
library.yaml  taxonomy.yaml  tags.yaml
items/<id>/item.md            metadata in front matter, your summary as the body
items/<id>/notes.md           your notes
items/<id>/refs.json          the paper's reference list (for citation links)
items/<id>/annotations.json   highlights / ink / figure snips
items/<id>/assets/            pictures you paste or snip, and PDFs you drop in
```

Every change is one atomic commit with a readable message, so GitHub keeps the full history.
Edits from several tabs are merged, not overwritten. Nothing here needs GitHub Actions or billing.

## Connect your data repo

1. Create an **empty private** repository, e.g. `readings-library`.
2. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new):
   *Only select repositories* → that repo → *Contents: Read and write*.
3. Open the app, paste `owner/readings-library` and the token. The app initialises the repo if it is empty.

The token stays in your browser (or only for the session), and the page may only talk to
api.github.com and the paper-metadata services it needs (enforced by a Content-Security-Policy).
Optional: an [OpenAlex key](https://openalex.org/settings/api) in Settings for better venues and references.

## Install the browser extension

```bash
npm run extension  # builds apps/extension/dist/chrome and apps/extension/dist/firefox
```

- **Chrome**: open `chrome://extensions`, turn on *Developer mode*, *Load unpacked* → pick
  `apps/extension/dist/chrome`. It stays installed; after a rebuild press its reload button.
- **Firefox**: open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → pick
  `apps/extension/dist/firefox/manifest.json`. Firefox removes temporary add-ons when it quits; to
  keep it, zip that folder and have it signed for free as an *unlisted* add-on on
  addons.mozilla.org (only you get it), or use Firefox Developer Edition with
  `xpinstall.signatures.required` set to `false`.

Then click the icon and connect the same repo with a token (the same one as the app's, or a second
one made the same way). The token is kept in the extension's own storage and only sent to GitHub.
What it can see: the address of your tabs, to show ✓ — checked inside the extension, never sent
anywhere — and the title and `<meta>` tags of a page when you ask to save it. It never reads a
page's text. “Open in the app” goes to `http://localhost:5180/` (changeable in its settings).

## Develop

```bash
npm run dev        # http://localhost:5173 with live reload
npm run check      # typecheck + unit tests
npm run build
npm run extension  # build the browser extension
```

`packages/core` holds everything that isn’t UI: schema, link canonicalisation, metadata resolvers,
the GitHub store + sync engine, citation graph and search. `apps/web` is the React app;
`apps/web/src/reader` is the PDF / video reader (pdf.js) and `apps/web/src/atlas` the graph and
map (force-graph, d3-hierarchy); both load only when opened. `apps/extension` is the browser
extension: its popup reuses the app's Add form and sync engine, and a small background script keeps
the ✓ badge current.

## Roadmap

- **Recall** — spaced resurfacing, export to BibTeX / Markdown.
