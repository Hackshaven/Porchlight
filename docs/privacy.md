# The "Your privacy" page

People ask what happens to what they send, who reads it and whether an AI sees it. This page answers them at `/privacy`, in plain words. It's linked at the foot of every page outside the staff desk, at the top of the forms that send something, and on the sign-in page.

It has two halves:

- **What the site does** is written by the site itself, from what is turned on. With no AI, nothing is said about AI. When you add photos to requests, the page starts to explain them.
- **What your association decides** comes from the pack: who reads requests, who looks after the site, how long things are kept, who to ask, and the day the board adopted the page.

## Turning it on

Add this to `community.json`. A new settings folder has it already.

```json
"privacy": {}
```

That's enough for a page that says what the site does, that the board hasn't adopted it yet, and that the board hasn't set how long to keep things. Leave `privacy` out and there is no page and no link to one.

| Field | What it says | Without it |
| --- | --- | --- |
| `readers` | Who reads requests, to finish "Your request goes to…" | The board, and the manager in `contacts` |
| `caretaker` | Who looks after the site and could open its records, such as `"a volunteer on the board"` | "Whoever looks after the site" |
| `kept` | How long you keep what people send, in a sentence or two | "The board hasn't set how long to keep it." |
| `ask` | Who to ask, in a sentence or two | The manager's name, email and phone |
| `adopted` | The day the board adopted the page, such as `"2027-02-10"` | "The board hasn't adopted it as a policy yet." |
| `file` | A page of your own ([below](#your-own-words)) | The site's words |

```json
"privacy": {
  "caretaker": "a volunteer on the board",
  "kept": "We keep a request for seven years after it's closed.",
  "adopted": "2027-02-10"
}
```

`readers` and `caretaker` go in the middle of a sentence, so start them with a small letter and leave off the period. `kept` and `ask` are whole sentences and can have [links](https://example.org).

## Before you publish it

The page speaks for your association, so it has to be true.

- [ ] **Read all of it on your own site**, not only the parts you filled in. If people other than the board and the manager open requests, such as a committee, say so in `readers`.
- [ ] **Name everyone who reads requests.** The usual words are the board and the manager. If you gave someone else a role that opens requests or architectural reviews, such as a committee, put them in `readers`.
- [ ] **Promise only what somebody will do.** Porchlight keeps every request until a person deletes it from the database. If `kept` says seven years, put the job on the board's calendar.
- [ ] **Think about what happens outside the site.** Backups, an email account the board shares, a newsletter list and cameras at the pool aren't Porchlight's, so it says nothing about them. Add them in a [page of your own](#your-own-words).
- [ ] **Have your association's attorney read it.** The page describes the software. It isn't legal advice, and Porchlight doesn't know your state's rules about privacy or records.
- [ ] **Have the board adopt it**, then fill in `adopted`.

**The page changes when the site does.** Turning on photos, sign-in, emails or AI adds a part to it, and so can an update of Porchlight. Read it again after either one. If the board has adopted it, show the board what changed.

## Your own words

If your attorney wrote a policy, or you have more to say, put it in a Markdown file in the pack and name it:

```json
"privacy": { "file": "pages/privacy.md" }
```

The file is the page. To keep what the site says about itself, add this line where it should go, with nothing else on it:

```md
{{this-site}}
```

Your words can go above it, below it or both:

```md
{{this-site}}

## Cameras

There is a camera at the pool gate. It keeps two weeks of video, and only the manager can watch it.
```

Leave out the title, because the page is always called "Your privacy". Without the `{{this-site}}` line, the page has your words and nothing from the site, so `readers`, `caretaker`, `kept` and `ask` have nowhere to go and the build says so. Then it's up to you to change the page when the site changes.

## What it knows

| The page mentions | When |
| --- | --- |
| Requests, the private link, who sees them and where they're kept | There is a records database (`DB`) |
| **Only the board** | The form offers it ([requests.md](requests.md#only-the-board)) |
| Emails to staff or to the sender | `NOTICES` turns them on ([requests.md](requests.md#emails)) |
| Photos and PDFs | There is a private bucket (`FILES`) |
| Polls and RSVPs | A form in `forms.json` takes answers, or staff started one, or there are answers on file |
| Signing in | `signIn` is in the pack and email is set up |
| Neighbor cards and messages | `neighbors` is in the pack |
| Email to the board's shared addresses | `mail` is in the pack ([mail.md](mail.md)), and there are a records database and a private bucket |
| How visits are counted | `visits` is in the pack ([visits.md](visits.md)), and there is a records database |
| The AI helper, and AI on requests | There is an AI binding. Cloudflare's promise not to train on it is there only for Cloudflare's own models |
| The check that a visitor is a person | Turnstile is set up |
| Light and dark | The pack has dark colors |
| Google | The pack still gets its fonts from there ([pack-format.md](pack-format.md#fonts)) |

It doesn't cover the board room, which residents don't use.

## Changing the words

The words are in `src/privacy.ts`. When you change what the site keeps, who sees it or where it goes, change them in the same pull request. `test/privacy.test.ts` reads the page every way a site can have it and checks that it's [plain](help.md#plain-words). It also fails when the code sets a cookie that the page doesn't mention, unless the test lists it as one that only the staff desk uses.
