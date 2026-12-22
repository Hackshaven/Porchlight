# The public demo

The demo is the real app with the made-up community in `packs/demo`, on a public address, with everything open to try: the request form, the staff desk, an owner's page, the documents and the AI helper. Its **About** page (`/demo`) suggests things to try and lists each file in the community pack, what it does and what a real association gathers to write it.

## How it works

- **The app is the same code.** `demo/worker.ts` calls the app's own `handle()`. What the demo adds is a bar at the top of each page, the About page and a pretend inbox.
- **Each visitor gets a private copy.** A copy is a small SQLite database in a Durable Object, made from the app's migrations and the samples in `demo/samples.ts`. A visitor who only looks around sees one shared copy. The first form they send starts their own, named by a random cookie. Nobody can see what someone else typed.
- **Copies erase themselves.** A visitor's copy lasts 24 hours. The shared copy is new each day, so its deadlines are always a little way off.
- **No email leaves.** Sign-in codes, receipts and updates go to the visitor's Emails page (`/demo/inbox`).
- **AI has a daily share.** `ASK_DAILY` caps answers for the whole demo. After that, a question still shows the matching passages.
- **The staff desk is open.** `handle()` takes a made-up staff member that only the demo passes. No setting turns it on, and `scripts/build-demo.ts` always builds from `packs/demo`, so a real community's pack can't end up behind an open desk.

## Run it

```sh
npm run demo          # the demo at http://localhost:8787
npm run demo:deploy   # publishes it to your own Cloudflare account
```

The AI helper runs on Cloudflare, so Wrangler needs you to be signed in (`npx wrangler login`). To run the demo without an account, take the `"ai"` line out of a copy of `wrangler.demo.jsonc`.

It fits the Workers Free plan: no D1 database, no email setup and no secrets. Starting a private copy writes a few hundred rows at most, so the free plan's 100,000 a day covers hundreds of visitors who try something. `COPY_LIMIT` slows down anyone starting many.

## Changing it

- **Samples:** `demo/samples.ts`. Ages are in days, so nothing goes stale. Use `example.org` addresses and 555-01xx numbers; a test checks.
- **The community:** `packs/demo`. When you add a kind of file, describe it in `PACKAGE` in `demo/pages.ts`. Until then the About page lists it under "Also in the package".
- **New bindings:** if the app starts using one, add it to `wrangler.demo.jsonc` and pass it in `appEnv()` in `demo/sandbox.ts`.
