# The public demo

The demo is the real app with the made-up community in `packs/demo`, on a public address, with everything open to try: the request form, the staff desk, an owner's page, the documents and the AI helper. Its **About** page (`/demo`) suggests things to try and lists each file in the community pack, what it does and what a real association gathers to write it. It starts by saying that the demo comes as it is, that the AI can be wrong, and that nobody should type anything real.

## How it works

- **The app is the same code.** `demo/worker.ts` calls the app's own `handle()`. What the demo adds is a bar at the top of each page, the About page and a pretend inbox.
- **Each visitor gets a private copy.** A copy is a small SQLite database in a Durable Object, made from the app's migrations and the samples in `demo/samples.ts`. A visitor who only looks around sees one shared copy. The first form they send starts their own, named by a random cookie. Nobody can see what someone else typed. Asking the AI helper doesn't start one, but it reads the visitor's own answers once they have a copy.
- **Copies erase themselves.** A visitor's copy lasts 24 hours. The shared copy is new each day, so its deadlines are always a little way off.
- **No email leaves or comes in.** Sign-in codes, receipts and updates go to the visitor's Emails page (`/demo/inbox`). The board room's inbox starts with two samples from `demo/minutes.ts`, and forwarding is off.
- **Nobody can leave a file.** The demo has no `FILES` bucket. Forms that take photos and PDFs on a real site show the box switched off, with the note in `FILES_OFF_NOTE` (`demo/sandbox.ts`).
- **AI has a daily share.** `ASK_DAILY` caps answers for the whole demo, and the shared copy keeps the count. A suggestion for a request, a packet summary and a draft of the minutes use the same share: one answer for each 8,000 characters the AI reads. After that, a question still shows the matching passages, and both can be written by hand.
- **Visits are counted, twice.** `/desk/visits` has made-up visits from `demo/samples.ts`, plus whatever happened in that copy today. The demo's real visitors are counted in a Durable Object of their own (`COUNTER` in `demo/sandbox.ts`), which no release and no alarm erases, and `/demo/visits` shows them to anyone. Everyone is a visitor there, whichever side they looked at, and nothing a visitor typed can show up on it.
- **The staff desk is open.** `handle()` takes a made-up staff member that only the demo passes. No setting turns it on, and `scripts/build-demo.ts` always builds from `packs/demo`, so a real community's pack can't end up behind an open desk. `/demo/desk?as=requests` shows this browser the desk of a [requests-only sign-in](requests.md#requests-only-sign-ins). `?as=review` and `?as=look` show what two of the sample [accounts](accounts.md) open, changes the visitor made to their roles included. `/demo/desk` goes back. Each of them has a [tour](help.md) of its own.

## Run it

```sh
npm run demo          # the demo at http://localhost:8787
npm run demo:deploy   # publishes it to your own Cloudflare account
```

The AI helper runs on Cloudflare, so Wrangler needs you to be signed in (`npx wrangler login`). To run the demo without an account, take the `"ai"` line out of a copy of `wrangler.demo.jsonc`.

After publishing, `node scripts/check-demo.ts https://your-demo-address` checks the live copy: the main pages, a private copy with a sample owner signed in, and one question to the AI helper.

It fits the Workers Free plan: no D1 database, no email setup and no secrets. Starting a private copy writes about 3,000 rows, indexes included, so the free plan's 100,000 a day covers about 30 visitors who try something. `COPY_LIMIT` slows down anyone starting many, and `SEND_LIMIT` anyone sending a flood of forms.

## Changing it

- **Samples:** `demo/samples.ts`, with the manager's reports and the meeting packet in `demo/reports.ts`, the reserve funds and insurance in `demo/money.ts`, the dues plan in `demo/dues.ts`, the yearly disclosures and records requests in `demo/records.ts`, the neighbors with cards in `demo/neighbors.ts` and 25 years of made-up weather in `demo/weather.ts`. The weather on the home page is always a windy day with a few clouds, and the made-up county has just posted about a grass fire, both from `demo/sandbox.ts`. Ages are in days, so nothing goes stale. Use `example.org` addresses and 555-01xx numbers; a test checks.
- **The community:** `packs/demo`. Its history, names, dates and look are in [demo-brand.md](demo-brand.md); read that before you add content or art, so the story stays one story. When you add a kind of file, describe it in `PACKAGE` in `demo/pages.ts`. Until then the About page lists it under "Also in the package".
- **New bindings:** if the app starts using one, add it to `wrangler.demo.jsonc` and pass it in `appEnv()` in `demo/sandbox.ts`.

## Screenshots

The Screenshots workflow photographs the demo's main pages at desktop and phone width before and after each pull request. Its summary lists the pages that changed. The **screenshots** file under Artifacts has the pictures, and `report.html` inside it shows before, after and what changed side by side. Some pages are there twice, the second time in the dark, and every page's contrast is checked both ways.

A changed page doesn't fail the check, because most design work changes pages on purpose. It fails when a page stops loading, or when it gets wider than the screen.

To run it yourself, with an older checkout in `../before`:

```sh
npm run screenshots -- --before ../before
```

Leave out `--before` to only take pictures. It uses the Chrome on your computer, or another with `--browser <path>`. The first pages in the list are the welcome and the tours, because a browser that has seen a tour no longer gets its welcome. When you add a page to the app, add it to `PAGES` in `scripts/screenshots.ts`, with `dark: true` if it has something new to see in the dark, such as a chart. The AI helper is a stand-in here, so the Ask page shows its form only.
