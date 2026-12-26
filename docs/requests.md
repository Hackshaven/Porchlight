# Requests and the staff desk

Owners and residents send requests, each one gets a private tracking page, and the board and the manager work them from a desk.

## How it works

- **`/request`**: a form with no sign-in. The person picks what it's about (a repair, an exterior change, a records request, a question, a concern, or something else), describes it, and may leave a name, email and phone. When the pack has a photo from above, they can also [mark the spot](forms.md#marking-a-spot-on-a-photo) on it, which puts the request on the board's map. A hidden trap field and a same-site check turn away simple spam. A pack can give a kind of request a form of its own, with the right questions for it, such as a repair or an exterior change; see [forms.md](forms.md). Links that bring words with them, such as Ask's "send your question", still open `/request`: `kind`, `title`, `body`, `where`, `urgency` (`routine`, `soon` or `urgent`), `part` and `to` fill in those boxes, and nothing is sent until the person presses the button. The [AI helper in people's own apps](ask.md#the-helper-in-peoples-own-ai-apps) can make such a link.
- **`/r/<link>`**: after sending, the person lands on a private page for that request. The link holds a random secret; the database stores only its SHA-256 hash. The page shows the status, deadlines, replies from staff and the person's own messages, and lets them add details. It never shows contact details or internal notes, is never cached, and sends no referrer.
- **`/desk/requests`**: open requests, soonest deadline first. [The desk's front page](accounts.md#the-front-page) shows the first few, and has a card for the ones that wait or are nearly due. Each request page shows everything, including contact details, and lets staff post a reply (shown to the requester), save an internal note, change the status, [change how it's sorted](#sorting-a-request), start or stop clocks, and [mark it as spam](#marking-spam). Where the site has Workers AI, it can also [suggest a sorting and draft a reply](#an-ais-suggestions). Replies and notes have [buttons](editor.md) for bold, links and lists. Every action goes in the audit log with the staff member's email. When the pack has a [3D map](map.md), staff can also say where a request is, and see the open ones on it.

## Requests-only sign-ins

A community manager often answers requests but shouldn't read the board's own work, such as draft questions about the manager's reports. Give them the **Community manager** role on the [Accounts page](accounts.md). Or, to keep it in the site's settings, put their email in `REQUEST_STAFF_EMAILS` instead of `STAFF_EMAILS`, and allow it in the Access application. Both open the same things.

- **What opens:** the list at `/desk/requests`, each request's page with its files, and everything staff do there: reply, save an internal note, change the status and the sorting, ask the AI for a suggestion, start and stop clocks, mark spam, and remove a file. Each action is logged under their email.
- **What stays closed:** every other address under `/desk/`, including the board room with its minutes and inboxes, reports, forms, questions and answers, people and homes, and the map. `mayOpenDesk` in `src/roles.ts` says what is open, so a page added to the desk later starts closed.
- **Where a request is:** they see the closest address and a link to the spot in Google Maps, instead of the board's map. Only someone whose role changes the map can move it.
- **Internal notes are shared.** They read every note on every request, old ones included. Once someone like this is on the desk, the note box tells the board so. Read the notes already there before you add the first person.
- **Someone on both settings lists** gets requests only, whatever role they have on the Accounts page. To see what a manager sees, add your own second address for a few minutes.
- **Moving someone from `STAFF_EMAILS` to `REQUEST_STAFF_EMAILS`** stops any [live calendar link](board.md#live-calendar-links) they made, as a role without the board room does.

To take the access away, use the person's page under Accounts and roles. For someone in the settings, remove the email from the list and from the Access application.

## Only the board

Someone with a concern about the manager needs a way to raise it that doesn't go to the manager. The request form asks **Who should see it?**, and "Only the board" keeps the request from everyone whose [role](accounts.md#roles) leaves those out, the manager first of all. `/request?kind=concern&to=board` opens the form with that picked.

- **What it hides:** the request isn't in their list or on their map, and its page, files and buttons answer the way a number nobody has used does. Numbers run in order, so a gap can show that a request exists, but nothing about it.
- **Emails** about it go to the people who can open it: `STAFF_EMAILS`, without anyone on `REQUEST_STAFF_EMAILS`, and anyone with such a role who asked for request emails. That holds even when `NOTICE_EMAILS` is set, because that list may reach the manager.
- **The sender's choice stands.** Staff can't share a request its sender kept to the board. The board can keep any other request to itself from the request's page, and share it again. The manager may have read it before then, and once it's shared they read every note on it.
- **It is offered only when it's true.** The form leaves the question out when the manager's address in `community.json` opens such requests, or when nobody does. If that changes while someone has the form open, their "Only the board" isn't sent: the form comes back and says who would see it.
- The community's own [forms](forms.md) don't ask. A read-only viewer token sees these requests, like everything else on the desk.

## Sorting a request

People don't always pick the right kind. Under **Change how it's sorted**, staff can change what a request is about, how soon it needs attention and which part of the house it concerns. An internal note says what changed.

- **The number stays the same**, so a question that turns out to be a repair keeps its `Q-`. The sender sees the new kind on their page. No email goes out.
- **A request sorted as a records request** gets the law's deadline, counted from the day it came in. One sorted as something else keeps its deadline until staff stop it.
- **The kind can't change** while the decision clock runs, after a decision is recorded, while it's on the [records log](records.md), or after it's closed.

## Marking spam

The [spam guards](#spam-guards) stop programs. They can't stop a person who types junk by hand. For that, a request's page has **Mark as spam**, for anyone whose role changes requests.

- **It's gone from everywhere else.** The open and closed lists, the front page and its counts, the deadlines, the map, the reviews and the records log leave it out. The **Spam** tab at `/desk/requests?show=spam` lists what was marked.
- **Nothing is deleted, and one press undoes it.** The list says what was just marked, with a button to put it back, and so does the request's own page. It goes back to the status it had. An internal note and the audit log say who marked it and when.
- **Deadlines don't stop.** A records request has to be answered by the same day whether or not someone took it for junk, so the clock runs on underneath. The page says so before and after, and the Spam tab shows the day. Put back, the request has the deadline it always had.
- **The sender gets no email.** Their private link says the request was closed because it looked like spam, and what to do if that's a mistake. They can't add to it, and the files that came with it no longer open there, so nobody can use the link to pass a file around. Staff can still open the files, and remove them.
- **What it's not for.** A request with a decision on it, or a line on the [records log](records.md), can't be marked, so the button isn't there: those are records to keep. Until the mark is off, staff can't reply, add a note, sort it or change its status.

In the database, a marked request is `closed`, with the time in `spam_at` and its earlier status in `spam_was` (migration `0030_spam.sql`). A new page that leaves out closed requests leaves out spam by itself. One that counts closed requests has to check `spam_at`.

## An AI's suggestions

When the site has [Workers AI](ask.md), staff can press **Suggest and draft** on an open request. The AI suggests how to sort it, says whether it may describe a danger right now, and drafts a reply from the published answers, the documents and "Who fixes this?", with a citation for each rule it uses.

**People decide.** It runs only when someone presses the button. The sorting changes when someone saves it, and the sender gets a reply when someone posts it.

- **What it reads:** the request, its answers, and the messages and replies since, after the site takes out the names, addresses, phone numbers and emails it finds. The rules that find them can miss one. It also gets the place when that has no number in it, and the kind of home when the sender is linked to one.
- **What it doesn't get:** the contact fields, internal notes, photos and files, and any request [only the board](#only-the-board) sees. Keeping a request to the board deletes what the AI suggested for it.
- **Where the text goes:** to Cloudflare's Workers AI, the same free model the Ask page uses, even when the board has a [paid AI](paid-ai.md) for its drafts. The forms that send a request say that staff can ask an AI about it.
- **Gaps.** What only staff know, such as who will come and when, is left as `[fill in: ...]`. A reply can't be posted while one is left in it, or while it has a mark where a name was taken out.
- **Promises.** The AI is told to make none. The page lists any sentence that says what someone will do, for a person to check.
- **Other languages.** The draft is in English, so staff can check it, and the page says which language the request is in.
- **How long it's kept:** until staff post a reply, close the request or clear it. Asking again replaces it. The audit log says who asked and when, and the Worker's log has counts only.

An architectural request that has a [review screen](reviews.md) gets the first read there instead. On a requests-only sign-in, which can't open that screen, the suggestion is on the request's page, and it never says how the request should be decided.

## Clocks

A clock starts on the event its rule names.

- **Records requests** start the law pack's `records-request` clock when the request arrives (Colorado: 10 business days, C.R.S. 38-33.3-317). Business days skip weekends but not holidays, so the due date can come out early, never late.
- **Architectural requests** start a decision clock of `community.clocks.architecturalDecisionDays` calendar days only when staff say the application is complete, because the clock runs from a complete application. With a `reviews.json` in the pack, that happens on the [review screen](reviews.md), which asks what's missing first and lets staff give the day the last piece came in. Without one, or for a requests-only sign-in, the button "Application is complete" is on the request's page and the clock runs from today. Either way, a new or waiting request becomes "Being reviewed".

Deadlines are calendar days in `community.timeZone` (default UTC).

## Setting it up

For a new community, follow [setup.md](setup.md), which has these steps in order. This is what each one is for.

1. **Database.** Create a D1 database and bind it as `DB` in your settings repo's `wrangler.jsonc`, with `"migrations_dir"` pointing at this repo's `migrations/`. Apply the migrations (`wrangler d1 migrations apply DB --remote`). Without `DB`, the porch works and `/request` says requests aren't turned on.
2. **Staff sign-in.** Put a Cloudflare Access application in front of `/desk` (or the whole site during a pilot), allowing named emails only. Then set these Worker variables:
   - `ACCESS_TEAM_DOMAIN`: your team address, such as `https://yourteam.cloudflareaccess.com`
   - `ACCESS_AUD`: the application's Audience (AUD) tag, from its settings
   - `STAFF_EMAILS`: comma-separated emails that open the whole desk. One or two people are enough: they add everyone else on the [Accounts page](accounts.md)
   - `REQUEST_STAFF_EMAILS` (optional): comma-separated emails that open requests and nothing else on the desk; see [Requests-only sign-ins](#requests-only-sign-ins)

   The app checks the Access token's signature, audience, issuer, expiry and email itself, so the desk stays closed if Access is misconfigured or bypassed.

   **Sign out** is at the top of the staff pages (the full-screen map has none), and on the page someone gets when their email has no access. A requests-only sign-in has it too. It opens `/desk/sign-out`, which sends them to Access's own sign-out address. Use it to switch to another account.

   Optional, for debugging while the site holds only test requests: `DESK_VIEWER_TOKENS`, comma-separated client IDs of Access service tokens (they end in `.access`). A listed token can open the desk read-only: it sees requests but gets no forms, and any change it tries is refused. Add a Service Auth policy for the token to the Access application. Remove the token from the list before real requests come in.
3. **Resident sign-in (optional).** Owners and residents can sign in by emailed code to see their requests and their home in one place; see [signin.md](signin.md).
4. **Local development.** `npm run db:local` creates the tables in a local SQLite file. Copy `.dev.vars.example` to `.dev.vars` to act as a staff member on `localhost` only.

## Privacy

[The "Your privacy" page](privacy.md) tells people most of this. Requests hold personal details, so they live only in the database, never in files or logs. Staff see contact details; the tracking page doesn't, except that for a few minutes after sending it shows the address the link is being emailed to, so a typo can be caught. A signed-in person's requests are tied to them and, once staff link them to a home, to that home ([signin.md](signin.md)). Photos and PDFs are kept in a private bucket and follow the rules below.

## Photos and PDFs

With an R2 bucket bound as `FILES`, the request form and the "Add details" form on the private link take photos and PDFs. Without the binding the forms take no files, and there is no box for them. (`FILES_OFF_NOTE` shows the box switched off with a note. It is there for the [public demo](demo.md).) Answers from the manager and [files on the board room's pages](board.md#files) use the same bucket and checks ([reports.md](reports.md#questions-for-the-manager)).

```jsonc
"r2_buckets": [{ "binding": "FILES", "bucket_name": "<your bucket>" }]
```

Keep the bucket private: no public access and no custom domain. The Worker is the only way in.

| Rule | What happens |
| --- | --- |
| What's accepted | JPEG, PNG and WebP photos, and PDFs. The type is read from the file's own bytes; the name and the browser's type are ignored. iPhone HEIC photos get a message saying how to send them as JPEG. |
| How much | Up to 6 files and 30 MB a form, 10 MB a file, 50 megapixels a photo, 30 files a request, and `UPLOAD_DAILY_LIMIT` files a day for the whole site (200 if unset). |
| Hidden details in photos | Removed before saving: camera details (EXIF), XMP, IPTC, comments and the extra pictures phones add. The orientation and the color profile stay so the photo looks right. |
| Location and time taken | Read from the photo before the details are removed, kept in the database, and shown only on the staff desk, to help find the spot. The sender's pages never show them. Staff can use the location to put the request on the [map](map.md#what-staff-add), which only staff see. |
| PDFs | Refused when they hold scripts, launch actions, attached files, XFA forms or a password, including names hidden in compressed object streams. One packed in a way the check can't open, or put together unlike other PDFs, is refused too, and the page says to print it to a new PDF. They are only offered as downloads, never shown in the page. |
| Speed | With `FORM_LIMIT` on, a sender over the limit is told so before their files are read. |
| File names | Not kept. Files show as Photo 1, PDF 1 and so on. |
| Who can open a file | Whoever has the request's private link (for files that came with what the sender can see), the signed-in sender, and staff on the desk. Files are sent with the type they were checked to be, `nosniff`, a sandbox policy and `no-store`. |
| Removing | Staff can remove a file from the desk. The stored copy is deleted, and the desk notes who removed it and when. |
| Logs | Counts only, such as "2 files saved". Never names, sizes per person or contents. |

The checks are careful, not perfect: a determined attacker could still craft a harmful PDF. That is why PDFs only download, and why staff should open them with an up-to-date viewer.

## Emails

With Cloudflare Email Service set up (the `EMAIL` binding and `EMAIL_FROM`, as for [sign-in](signin.md)), `NOTICES` turns on request emails. It takes `staff`, `requester` or both, comma-separated, and is off when empty.

| Email | Goes to | Says |
| --- | --- | --- |
| New request | Staff | The id, title, kind, urgency and place, and a link to the desk |
| New message from the sender | Staff | That a message came in, and a link to the desk |
| Receipt | The sender | Their private tracking link |
| Update | The sender | A staff reply (quoted, with its links and lists), a new status, or a started decision clock |

- **Staff** are `NOTICE_EMAILS` if set, otherwise everyone on `STAFF_EMAILS` and `REQUEST_STAFF_EMAILS` and, either way, people on the [Accounts page](accounts.md#adding-someone) who asked for these emails and whose role opens the request (up to 10 addresses in all). For a request [only the board](#only-the-board) sees, they are the people who can open it.
- **The sender** is their account's address if they were signed in (signing in proved they get mail there), otherwise the email typed on the form. Internal notes never send an email.
- **Less is more.** A staff email leaves out the request's text and the sender's contact details: they're on the desk. A receipt never repeats what the sender typed, so the form can't be used to mail strangers someone else's words.
- **Limits.** `NOTICE_HOURLY_LIMIT` (default 30) caps request emails per hour across the site, counted separately for staff emails and emails to senders, so senders' emails can never use up the staff's share. Every try counts, sent or failed. Emails go out after the page answers, and a failed email never stops a request.
- **The desk shows each email** on the request page: sent, or not sent and why. On the Workers Free plan Email Service only sends to verified addresses, so other senders show "not sent" until the account moves to Workers Paid.
- `NOTICE_FROM` sets a different sender address on the same domain, such as `requests@example.org`. Replies to these emails aren't read, and each email says so.
- The email log (`email_log`) keeps the time, the request, the kind of email and the result. It keeps no addresses and no text.

## Spam guards

Two optional guards for the forms anyone can send: the request form, a sender's messages, sign-in and Ask. For what still gets through, see [Marking spam](#marking-spam).

- **`FORM_LIMIT`**, a Workers rate limiter keyed by the visitor's address, slows down anyone sending many forms in a minute. Ask has its own limiter, `ASK_LIMIT`. If a limiter fails, forms and questions go through.
- **Turnstile**, Cloudflare's check that a visitor is a person, turns on when both `TURNSTILE_SITE_KEY` (a variable) and `TURNSTILE_SECRET` (a secret) are set. It shows on the request form for people who aren't signed in, on sign-in and on Ask. Only those pages may load its one script and frame from `challenges.cloudflare.com`; every other page still runs no scripts. If Cloudflare can't confirm the check, the form isn't accepted and keeps what the visitor typed. To try it locally, use Cloudflare's test keys (site key `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`), which always pass.

```jsonc
"ratelimits": [
  { "name": "FORM_LIMIT", "namespace_id": "1001", "simple": { "limit": 10, "period": 60 } },
  { "name": "ASK_LIMIT", "namespace_id": "1002", "simple": { "limit": 6, "period": 60 } }
]
```

