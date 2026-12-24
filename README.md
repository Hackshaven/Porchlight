# Porchlight

Open-source software for neighborhood associations, built on Cloudflare Workers.

Porchlight gives an owners association one place for the things neighbors actually look for: who fixes what, what needs approval, the paint colors, the next meeting, and how to send a request. The board and the manager get dashboards with clocks for legal deadlines and an AI helper that drafts, but never decides.

The code is the same for every community. Everything that makes a site about one particular neighborhood (its name, history, rules in plain language, colors, contacts and settings) comes from a **community pack** that each deployment keeps in its own private repo. This repo ships a made-up demo community, Maple Commons, so you can run it right away.

> Status: phase 1 in progress. The public "porch" works (home page, house explorer, paint colors, custom pages), a knowledge base of questions and answers that staff edit on the desk, with tags, search and history ([docs/answers.md](docs/answers.md)), requests with private tracking links and a staff desk behind Cloudflare Access ([docs/requests.md](docs/requests.md)), a document library whose search quotes each passage with its document, page and section ([docs/pack-format.md](docs/pack-format.md#libraryjson)), an Ask page where an AI helper answers from those answers and documents and cites them ([docs/ask.md](docs/ask.md)), resident sign-in by emailed code with a "Your home" page ([docs/signin.md](docs/signin.md)), request emails with optional spam guards ([docs/requests.md](docs/requests.md#emails)), forms described in the pack, from exterior change requests to RSVPs and straw polls ([docs/forms.md](docs/forms.md)), a review screen for exterior changes, from "is it complete?" to the decision letter ([docs/reviews.md](docs/reviews.md)), a 3D map of the neighborhood with layers for everyone, residents or the board ([docs/map.md](docs/map.md)), and a prototype board room for projects, deadlines, meetings and decisions ([docs/board.md](docs/board.md)), which also reads the manager's monthly reports and puts a meeting's packet on one page ([docs/reports.md](docs/reports.md)), shows the budget, how long the reserves last and what the insurance covers ([docs/money.md](docs/money.md)), keeps what owners get each year and their requests to see records ([docs/records.md](docs/records.md)), and drafts minutes from a recording, with a private inbox for forwarded email and transcripts ([docs/minutes.md](docs/minutes.md)). A director's own AI agent can read the board room by signing in, and change nothing ([docs/agents.md](docs/agents.md)). A community can pay for a better AI for the board's drafts ([docs/paid-ai.md](docs/paid-ai.md)). Give it a location, and public weather records fill in snow days on the board calendar and a climate page for planning ([docs/climate.md](docs/climate.md)).

## Try it

**[Open the live demo](https://porchlight-demo.erichackathorn.workers.dev)**: Maple Commons with everything open to try, including the staff desk. Each visitor gets a private copy that erases itself after a day. [About the demo](https://porchlight-demo.erichackathorn.workers.dev/demo) shows what goes into a community's package, and [docs/demo.md](docs/demo.md) explains how it works.

To run it yourself, you need Node 22.18 or later.

```sh
npm install
npm test          # builds the demo pack and runs the tests
npm run db:local  # creates the local records database (once)
npm run library -- --out .wrangler/library.sql && npx wrangler d1 execute DB --local --file .wrangler/library.sql   # loads the demo documents
cp .dev.vars.example .dev.vars   # act as a staff member on localhost
npm run dev       # serves the demo at http://localhost:8787 (staff desk at /desk)
```

## How a real community uses it

1. Make a **private** settings repo with a `pack/` folder (see [docs/pack-format.md](docs/pack-format.md)), your own `wrangler.jsonc`, and a `deny-list.txt` of words that must never appear in this public repo.
2. Build with your pack: `PACK_DIR=../your-settings/pack npm run build`.
3. Deploy from the settings repo, with your Cloudflare account and ids kept there.

```
porchlight/                 public: app code, block library, law packs, demo community
your-settings-repo/         private: community pack, brand, wrangler settings, deny list
Cloudflare D1 and R2        records: owners, requests, votes, files (never in any repo)
```

## What's in here

| Path | What it is |
| --- | --- |
| `src/` | The Worker: routing, pages, safe Markdown, pack validation |
| `demo/` | The public demo: sample records, a private copy for each visitor and a page about the package |
| `viewer/` | The 3D map's browser script, built on three.js |
| `reader/` | The script that reads PDF reports in the browser, built on pdf.js |
| `editor/` | The editor with buttons for staff boxes that take formatted text, built on ProseMirror ([docs/editor.md](docs/editor.md)) |
| `packs/demo/` | Maple Commons, a made-up community used for development and tests |
| `packs/law/` | Clocks and notes from public law, shared by every community in a state (CC BY 4.0) |
| `migrations/` | The D1 records schema |
| `scripts/build-pack.ts` | Validates a pack folder and bundles it for the Worker |
| `scripts/demo-map.ts` | Draws the demo community's made-up 3D map |
| `scripts/check-deny-list.ts` | Fails if a private deny list matches anything in the repo or its history |

## Keeping communities out of the code

This repo must never hold a real community's name, streets, people, domains or documents. Three things enforce that:

- `.gitignore` ignores every pack except the demo and the law packs.
- CI runs `scripts/check-deny-list.ts` with a private list stored as a repository secret. It reports file, line and term number only, so the log never repeats the private words.
- Reviewers check new examples and tests use made-up names, `example.org` addresses and 555-01xx phone numbers.

## Roadmap

| Phase | What it adds |
| --- | --- |
| 0 | Public porch from a community pack (done) |
| 1 | Requests with private tracking pages and clocks, a staff desk behind Cloudflare Access (done); document library with cited search (done); Ask page that answers from the documents with citations (done); resident sign-in by emailed code, with a "Your home" page (done; passkeys later); request emails, rate limits and an optional Turnstile check (done); forms from the community pack (done); questions and answers edited on the desk, with search, tags and history (done); 3D map from the community pack, where staff can save pins, fence conditions and where a request is (done); a review screen for architectural requests, with past decisions and drafted letters (done) |
| 2 | Board room: needs-you queue, projects, vendor contracts, budget, reserves and insurance, yearly disclosures and a records request log, meeting packet digest, minutes drafted from a recording (prototype) |
| 3 | More AI helpers: request triage and draft replies (drafts only) |
| 4 | Connectors and plugins: email forwarding and transcripts (prototype), document stores |

## License

Code: [Apache License 2.0](LICENSE). Law packs and the demo community: CC BY 4.0. See [NOTICE](NOTICE).
