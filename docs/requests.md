# Requests and the staff desk

Phase 1 adds requests from owners and residents, a private tracking page for each one, and a desk where the board and the manager work them.

## How it works

- **`/request`**: a form with no sign-in. The person picks what it's about (a repair, an exterior change, a records request, a question, a concern, or something else), describes it, and may leave a name, email and phone. A hidden trap field and a same-site check turn away simple spam.
- **`/r/<link>`**: after sending, the person lands on a private page for that request. The link holds a random secret; the database stores only its SHA-256 hash. The page shows the status, deadlines, replies from staff and the person's own messages, and lets them add details. It never shows contact details or internal notes, is never cached, and sends no referrer.
- **`/desk`**: open requests, soonest deadline first. Each request page shows everything, including contact details, and lets staff post a reply (shown to the requester), save an internal note, change the status, and start or stop clocks. Every action goes in the audit log with the staff member's email.

## Clocks

A clock starts on the event its rule names.

- **Records requests** start the law pack's `records-request` clock when the request arrives (Colorado: 10 business days, C.R.S. 38-33.3-317). Business days skip weekends but not holidays, so the due date can come out early, never late.
- **Architectural requests** start a decision clock of `community.clocks.architecturalDecisionDays` calendar days only when staff press "Application is complete", because the clock runs from a complete application.

Deadlines are calendar days in `community.timeZone` (default UTC).

## Setting it up

1. **Database.** Create a D1 database and bind it as `DB` in your settings repo's `wrangler.jsonc`, with `"migrations_dir"` pointing at this repo's `migrations/`. Apply the migrations (`wrangler d1 migrations apply DB --remote`). Without `DB`, the porch works and `/request` says requests aren't turned on.
2. **Staff sign-in.** Put a Cloudflare Access application in front of `/desk` (or the whole site during a pilot), allowing named emails only. Then set these Worker variables:
   - `ACCESS_TEAM_DOMAIN`: your team address, such as `https://yourteam.cloudflareaccess.com`
   - `ACCESS_AUD`: the application's Audience (AUD) tag, from its settings
   - `STAFF_EMAILS`: comma-separated emails allowed to use the desk

   The app checks the Access token's signature, audience, issuer, expiry and email itself, so the desk stays closed if Access is misconfigured or bypassed.

   Optional, for debugging while the site holds only test requests: `DESK_VIEWER_TOKENS`, comma-separated client IDs of Access service tokens (they end in `.access`). A listed token can open the desk read-only: it sees requests but gets no forms, and any change it tries is refused. Add a Service Auth policy for the token to the Access application. Remove the token from the list before real requests come in.
3. **Resident sign-in (optional).** Owners and residents can sign in by emailed code to see their requests and their home in one place; see [signin.md](signin.md).
4. **Local development.** `npm run db:local` creates the tables in a local SQLite file. Copy `.dev.vars.example` to `.dev.vars` to act as a staff member on `localhost` only.

## Privacy

Requests hold personal details, so they live only in the database, never in files or logs. Staff see contact details; the tracking page doesn't. A signed-in person's requests are tied to them and, once staff link them to a home, to that home ([signin.md](signin.md)). Coming next: email notices (so people needn't keep the link) and file uploads for drawings and photos.
