# Counting visits

How many people use the site, what they open and how long they stay, on a page of the staff desk (`/desk/visits`). It needs no script, no cookie and no other company: the site counts the pages it sends. It's off until a pack turns it on.

## What the page shows

Three groups, each on a tab of its own:

- **Residents**: everyone who isn't signed in to the staff desk. The site can't tell an owner from a buyer or a passer-by, so they're all here.
- **Board**: everyone with a staff sign-in who isn't the manager, committee members included.
- **Manager**: anyone with a [requests-only sign-in](requests.md#requests-only-sign-ins), the manager's address in `community.json`, and anyone whose role answers the board's questions.

For each, over 7 days, 30 days or 12 months: how many people came, their visits, the pages they opened, what they did, and how long they stayed. The page is for people whose role opens the board room.

**The days each person came in.** On the Board and Manager tabs, administrators also see a list by name: days here, saves, pages, and the last day. People with a sign-in who never came are on it too. Everyone else with the page sees totals.

It says who opened the site, and nothing more. A director may do their whole part by phone, by email or at a meeting. Ask before you read anything into a low number, and don't put the list in the minutes without the people on it knowing.

## Turning it on

Add this to the pack's `community.json`:

```json
"visits": {}
```

It needs the records database, and nothing is counted from before that day. To stop, take it out: the page closes, and what was counted stays in the database until someone deletes it. The last day's codes stay too, because no next visitor comes to clear them. This makes them mean nothing:

```sh
npx wrangler d1 execute DB --remote --config ../wrangler.jsonc --command "DELETE FROM visit_salts"
```

**Tell people first.**

1. **Directors and the manager**, because their days are counted by name. Help on the staff desk says so to each of them, and so does the message for someone you [add](accounts.md#adding-someone). A line at a meeting is better still.
2. **Residents**. The [privacy page](privacy.md) says it by itself, if the pack has one that the site writes. Otherwise put it on whatever page says what the site keeps. Something like: "We count how many people use this site and which pages they open. We don't use cookies for it, we don't know who you are, and we never keep what you search for."

## What is counted, and what isn't

| Counted | Never kept |
| --- | --- |
| The kind of page, such as "Calendar" or "A private link to a request" | The address of a private link, or which request it was |
| Which published answer, document, form or page of your own | What someone typed in a search |
| That someone searched, asked the AI helper, sent a request, signed in and so on | What they asked, or what the request said |
| For staff: the day, how many pages, and how many saves, by name | Which pages a staff member opened, by name |

**A person** is a browser at an address on one day. The site makes a code from the visitor's internet address and the name of their browser, mixed with a random number for that day. When the next day's first visitor comes, the codes and the random number are deleted and only the totals stay. So the same person tomorrow is a new one, and nobody can work back from the code. It also means:

- Two people on the same home internet, with the same kind of phone, count as one.
- One person with a phone and a laptop counts as two.
- There is no count of different people in a month. The page shows people a day instead.

**A visit** ends after half an hour away. Its length is from its first page to its last, so a visit with one page has none, and the rest run short.

**Only browsers opening a page count.** A browser says when it's opening a page (`Sec-Fetch-Mode`). Search engines, scanners and other programs rarely do, and the ones that name themselves are left out. So are browsers from before 2023, which don't say it. A program that copies a browser in every way would still be counted. A page the browser kept from a few minutes ago doesn't reach the site, so it isn't counted a second time.

**On the Ask page**, a word or two is a search. A question counts once, when it's sent to the helper, and the answer that comes in is part of the page that's already open.

**A save** is anything a staff member saved, posted, published or sent from the desk. Pressing Save with nothing changed isn't one, and neither is a save that was turned away because someone else had saved first.

**Staff on the public pages** are recognized by Cloudflare's sign-in, so a director who reads the calendar while signed in is with the board. In a browser that isn't signed in, they're a visitor like anyone else.

## What it writes

One row a day for each group stays for good, a few hundred bytes. The days staff came in stay two years.

While a day goes on, each counted page writes about four rows. It stops at 5,000 pages a day (`DAILY_MOST` in `src/visits.ts`), because Cloudflare's free plan stops the whole database once it has written 100,000 rows in a day, and a flood of visits must never close the request form. A day that reached the limit shows too few.

Counting starts after the page is on its way, so nobody waits for it. If it fails, the page still opens and the [log](security.md#what-the-log-says) has a line that says `"event":"visits"`.

[Backups](running.md#backups) have every day that is over. Today's visits aren't in them.

## Cloudflare's own counters

Cloudflare shows requests and "unique visitors" for a domain without any setup. Most of those are programs looking for weak sites, so the numbers are far higher than the people who came. They're still useful for one thing, which is seeing where a flood comes from.

Cloudflare can also add a counter of its own to every page, called **Web Analytics**, and it's on by itself for new free domains. The site's security settings stop its script from running, so it counts nothing here. It would also send the address of each page to Cloudflare's counter, private links to requests included. Turn it off: in Cloudflare, open **Web Analytics**, choose **Manage site** beside the address, then **Disable**.
