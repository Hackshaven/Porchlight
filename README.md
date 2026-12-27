# Porchlight

Open-source software for neighborhood associations, built on Cloudflare Workers.

Porchlight gives an owners association one place for the things neighbors actually look for: who fixes what, what needs approval, the paint colors, the next meeting, and how to send a request. The board and the manager get dashboards with clocks for legal deadlines and an AI helper that drafts, but never decides.

The code is the same for every community. Everything that makes a site about one particular neighborhood (its name, history, rules in plain language, colors, contacts and settings) comes from a **community pack** that each deployment keeps in its own private repo. This repo ships a made-up demo community, Maple Commons, so you can run it right away.

**[Open the live demo](https://porchlight-demo.erichackathorn.workers.dev)** and try everything, the staff desk included. Each visitor gets a private copy that erases itself after a day.

## What it does

**For owners and residents**

- Who fixes what, on a picture of the house, with the section of the documents it comes from. Paint colors, meeting dates and pages of your own.
- [Questions and answers](docs/answers.md) that staff edit on the site, and a [document library](docs/library.md) whose search quotes each passage with its document, page and section.
- [Ask](docs/ask.md): an AI helper that answers from those answers and documents, and shows where each answer comes from.
- [Requests](docs/requests.md) with a private tracking link, photos and emails, and [forms](docs/forms.md) for repairs, exterior changes, RSVPs and straw polls.
- [News and dates](docs/news.md): announcements and weather alerts on the home page, and a calendar people can follow in Apple Calendar, Google Calendar or Outlook.
- [Alerts and emergencies](docs/safety.md): the county's emergency posts, a line of your own under a weather alert, and a page that says who to call.
- [The weather on the home page](docs/banner.md): the reading from the nearest station, and a banner that follows the sky, the hour and the season.
- [Sign-in by emailed code](docs/signin.md), with a page about their own home.
- [A tour and a Help page](docs/help.md) for a first visit, in plain words: one for anyone, one for someone's own page, and one for the staff desk that follows each person's role.
- [A page about their privacy](docs/privacy.md), in plain words: who reads a request, what AI gets to see and how long things are kept. The site writes it from what is turned on, and each association fills in what it decides.
- [Neighbor cards and Lend a hand](docs/neighbors.md), for people who want them: say hello, borrow a ladder and write to each other without giving out an address. Off until a community turns it on.

**For the board and the manager**

- A [staff desk](docs/requests.md) for requests, with clocks for legal deadlines, and [roles](docs/accounts.md) that say what each director, manager or committee member opens.
- [An AI's suggestions](docs/requests.md#an-ais-suggestions): how to sort a request, and a draft reply from the community's own documents. Nothing goes out until someone posts it.
- A [review screen](docs/reviews.md) for exterior changes, from "is it complete?" to the decision letter, with the rules that apply and similar past decisions.
- A [board room](docs/board.md) with projects, deadlines, meetings, decisions, vendor contracts and price history. It reads the [manager's monthly reports](docs/reports.md), puts a meeting's packet on one page, shows the [budget, reserves and insurance](docs/money.md), works out [next year's dues](docs/dues.md) by your own rules, checks the fees on [recorded sales](docs/property.md), and keeps [what owners get each year and their requests to see records](docs/records.md).
- [Minutes](docs/minutes.md) drafted from a transcript, each note beside the words that were said, and a private inbox for forwarded email and recordings.
- [Shared email](docs/mail.md) for the board, such as `secretary@`: it goes to whoever holds the office, they answer from their own mailbox, and the association keeps all of it when someone new takes over. Off until a community turns it on.
- A [3D map](docs/map.md) with layers for everyone, residents or the board, which people can also measure on and walk through at eye level, and [snow days and a climate page](docs/climate.md) from public weather records.
- [A count of visits](docs/visits.md): how many people use the site, what they open and how long they stay, with no cookies or scripts. Residents are only numbers. For the board and the manager, administrators see which days each person came in. Off until a community turns it on.
- [A director's own AI agent](docs/agents.md) can read the board room by signing in, and change nothing. Money, contracts and the manager's reports stay closed to it until an administrator opens them.

AI drafts, and people decide. Nothing it writes is sent, approved or recorded until a person presses the button. It runs on Cloudflare's free allowance, or on [a model the community pays for](docs/paid-ai.md).

## Set one up for your community

Your association runs its own copy, in its own account, and is [responsible for it](#license).

- **[docs/setup.md](docs/setup.md)** goes from nothing to a working site. The first two steps run on your own computer, need no accounts and cost nothing.
- **[docs/running.md](docs/running.md)** is for whoever looks after it: updates, backups, people coming and going, and what to do when something breaks.
- **[docs/security.md](docs/security.md)** lists the settings that keep records safe, the limits on signing in, and how soon to fix things.
- **[docs/pack-format.md](docs/pack-format.md)** explains every file in a community pack.
- **[CHANGELOG.md](CHANGELOG.md)** says what each version changes and whether there is anything to do by hand.

```
porchlight/             public: the app, law packs, a made-up demo community, a starter folder
my-settings/            private: your community pack, Cloudflare settings, deny list
Cloudflare D1 and R2    records: requests, owners, votes, minutes, files (never in any repo)
```

## Work on the code

You need Node 22.18 or later.

```sh
npm install
npm test          # builds the demo pack and runs the tests
npm run types     # checks the types
npm run db:local  # creates the local records database (once)
npm run library -- --out .wrangler/library.sql && npx wrangler d1 execute DB --local --file .wrangler/library.sql   # loads the demo documents
cp .dev.vars.example .dev.vars   # act as a staff member on localhost
npm run dev       # serves the demo at http://localhost:8787 (staff desk at /desk)
```

[docs/demo.md](docs/demo.md) explains the live demo, and the before and after pictures on every pull request. [CONTRIBUTING.md](CONTRIBUTING.md) says how to report a bug or send a change, and [AGENTS.md](AGENTS.md) has the rules for the code, for people and AI coding agents alike.

## What's in here

| Path | What it is |
| --- | --- |
| `src/` | The Worker: routing, pages, safe Markdown, pack validation |
| `demo/` | The public demo: sample records, a private copy for each visitor and a page about the package |
| `viewer/` | The 3D map's browser script, built on three.js |
| `reader/` | The script that reads PDF reports in the browser, built on pdf.js |
| `editor/` | The editor with buttons for staff boxes that take formatted text, built on ProseMirror ([docs/editor.md](docs/editor.md)) |
| `answer/` | The script that shows the AI helper's answer above what a search found ([docs/ask.md](docs/ask.md#what-the-box-does)) |
| `copy/` | The script for the Copy button beside a field, such as the calendar's address |
| `skill/` | How the AI helper works in people's own AI apps, filled in from each community's pack ([docs/ask.md](docs/ask.md#the-helper-in-peoples-own-ai-apps)) |
| `skill-board/` | How an AI agent helps with board work once someone signs it in to the board room, filled in the same way ([docs/agents.md](docs/agents.md#the-guide-to-board-work)) |
| `starter/` | The private settings folder a new community starts from |
| `packs/demo/` | Maple Commons, a made-up community used for development and tests |
| `packs/law/` | Clocks and notes from public law, shared by every community in a state (CC BY 4.0) |
| `migrations/` | The D1 records schema |
| `scripts/new-community.ts` | Makes a new community's settings folder from `starter/` |
| `scripts/build-pack.ts` | Validates a pack folder and bundles it for the Worker |
| `scripts/fonts.ts` | Brings a pack's fonts over from Google Fonts, so the site serves them itself |
| `scripts/backup.ts` | Copies the records and files to your own computer |
| `scripts/sync-library.ts` | Brings the public documents in line with a Google Drive folder |
| `scripts/demo-map.ts` | Draws the demo community's made-up 3D map |
| `scripts/check-deny-list.ts` | Fails if a private deny list matches anything in the repo or its history |

## Keeping communities out of the code

This repo must never hold a real community's name, streets, people, domains or documents. Three things enforce that:

- `.gitignore` ignores every pack except the demo and the law packs.
- CI runs `scripts/check-deny-list.ts` with a private list stored as a repository secret. It reports file, line and term number only, so the log never repeats the private words.
- Reviewers check new examples and tests use made-up names, `example.org` addresses and 555-01xx phone numbers.

## What's next

Everything under [What it does](#what-it-does) is built. These are ideas, not promises:

- law packs for more states. There is one, for Colorado, and [a new one](docs/setup.md#9-if-your-state-isnt-there-yet) is the most useful thing a community elsewhere can add
- documents kept somewhere other than Google Drive
- passkeys, for people who would rather not wait for an emailed code

## License

Code: [Apache License 2.0](LICENSE). Law packs and the demo community: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode.en). See [NOTICE](NOTICE).

**No warranty.** Porchlight is free and comes as it is. As far as the law allows, there is no warranty of any kind, and the people who write it aren't liable for what comes of using it. The exact words are in sections 7 and 8 of the Apache License, and in section 5 of CC BY 4.0. This note doesn't add to them or change them.

**Your site is yours.** An association that runs Porchlight is responsible for its own site: the records in it and who can open them, backups, what its pages and its AI helper say, and its legal deadlines. A law pack is a starting point, not legal advice, so have your association's attorney check it before you rely on it.
