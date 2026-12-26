# Neighbor cards and Lend a hand

A way for neighbors to meet, for people who want one. It has three parts, all under **Neighbors** in the menu:

- **Neighbor cards** (`/neighbors`): a first name, what someone enjoys, pets and languages, with a barn quilt in place of a photo.
- **Lend a hand** (`/neighbors/hands`): small favors, asked for or offered. A ladder to borrow, a dog to walk, a driveway to shovel.
- **Messages** (`/neighbors/messages`): one neighbor writes to another through the site, and neither sees the other's email address.

It's off until a pack turns it on. Nobody is on it until they write a card themselves, and nobody has to.

## Before you turn it on

1. **Choose who looks at reports.** One or two volunteers are better than the board or the manager, because neighbors say more to each other when the people who send violation letters aren't reading. [Giving a volunteer the page](#giving-a-volunteer-the-page) is below.
2. **Ask the board.** It's the association's site, so the board should know what it is, who checks it and what the association doesn't do: it doesn't arrange, check or insure anything in Lend a hand, and the page says so.
3. **Make sure the site can write to residents.** Signing in takes an emailed code, and a message only helps if its reader hears about it. On Cloudflare's free plan, email reaches only [addresses the account has checked](signin.md#setting-up-the-sending-domain).
4. **Link people to their homes.** Only someone [linked to a home](signin.md#linking-a-person-to-a-home) can open any of it.

Then add this to the pack's `community.json`, which also needs `signIn`:

```json
"neighbors": {}
```

To turn it off again, take that out. Every page closes, and the records stay in the database until someone deletes them.

### Trying it first

To try it on your own site before anyone else can see it, use this in place of `neighbors`. It takes the same [settings](#settings).

```json
"neighborsTrial": {}
```

- **Only people whose role opens Neighbor cards can see it.** That's administrators, until you [open it to someone else](#giving-a-volunteer-the-page). Everyone else gets "Page not found", the same as before. When someone's role stops opening it, their card and posts stop showing, and nobody can write to them.
- **The rest of the site doesn't mention it.** It isn't in the menus, on the home page or the desk's front page, or in the help and tours. The [count of visits](visits.md) leaves it out too.
- **To open it,** sign in at `/signin` with the email that opens the desk, and look for **Neighbors** on Your home. That email has to be linked to a home. The pages link to what was reported.
- **To try messages and reports,** you need two people, so sign in with a second administrator's email in another browser.

**Before you open it to everyone, each tester deletes their card,** from **Your card**. That takes their posts and messages too. What's left from a trial is there for everybody once you change `neighborsTrial` to `neighbors`.

## Settings

| Field | What it does |
| --- | --- |
| `intro` | The line under the page's heading, 200 characters at most |
| `quilts` | Four sets of colors for the quilts, in place of the ones that come with the app |

```json
"neighbors": {
  "intro": "Say hello to the people next door.",
  "quilts": [
    { "name": "Green", "main": "#2e5e4e", "center": "#d9a441", "accent": "#7fa07a", "ground": "#f7f1e3" },
    { "name": "Red", "main": "#9c3b2e", "center": "#d9a441", "accent": "#2e5e4e", "ground": "#f7f1e3" },
    { "name": "Blue", "main": "#3b5b7a", "center": "#d9a441", "accent": "#9c3b2e", "ground": "#f7f1e3" },
    { "name": "Gold", "main": "#d9a441", "center": "#f7f1e3", "accent": "#9c3b2e", "ground": "#3b5b7a" }
  ]
}
```

A card remembers the place of its colors in the list, so change a set's colors where it stands instead of moving it.

## What keeps it safe

- **Only signed-in neighbors.** The public, search engines, the AI helper and [people's own AI agents](agents.md) can't read any of it. Pages are sent with `no-store` and `noindex`.
- **Everything starts blank and hidden.** A card shows only after its owner presses **Share my card**. Each line has a switch, and a hidden line never turns up in a search.
- **No photos, last names, emails, phone numbers or house numbers.** Someone can name their street or their kind of home, or leave both out.
- **The app turns some things away as people type them:** email addresses, phone numbers, street addresses, dates away from home, links, selling, and a short list of unkind words. In a message, contact details get a warning instead, because two people may want to trade numbers.
- **Anyone can report** a card, one line of it, a post or a conversation. The card, line or post is hidden from everyone at once, until a person has looked.
- **Anyone can hide from one person,** who isn't told. That person can't see their card or posts, or write to them.
- **Limits:** five posts up at a time, 60 messages and 10 new conversations a day, and 10 reports a day, of which the first five hide something.
- **Posts leave by themselves** after a week, two weeks or a month.
- **It isn't for rules, violations or dues.** The pages say so to neighbors and to the person who checks reports. The app can't enforce it, so the board has to mean it.

## Checking reports

**Staff desk, Cards to check** (`/desk/neighbors`) lists what was reported, with the words, the reason and the day. It never says who reported something.

- **Take it off the card** or **Take the post down** removes it. The person finds a note on their card that says what came down and why, and gets an email that something did.
- **Put it back** shows it to everyone again. A second report about the same words doesn't hide them.
- **Take it off and don't allow it again** also turns those words away from every card from then on.
- **Stop** someone **from sharing or writing** hides their card and posts, and stops their messages, until you let them back on the same page. Use it when one person keeps at it. They can still read their messages and delete their card.
- **A reported conversation** shows its messages, and only then. Nobody on the staff desk can open a conversation that nobody reported. The person who wrote isn't told that it was reported. Closing it means neither can write there again. If both of them reported it, that's one thing to settle, and you can stop either person.
- **New words on cards** lists what people typed under "Things you enjoy". **Add to the list** offers a word to everyone, so people who like the same thing use the same word. **Leave it on the card** is for a word that suits one person. **Don't allow it** takes it off every card, along with anything longer that has it, and the app won't accept it again.

The first decision about a report is the one that counts. Nobody can settle a report about themselves. When there's only one volunteer, an administrator does it.

### Giving a volunteer the page

1. On **Staff desk, Accounts and roles**, start a new role, such as "Neighbor volunteer". Set **Neighbor cards** to **Look and change** and leave every other part closed.
2. Add the person with that role, and tick the box for emails. They get one email when a report comes in and nothing else is waiting.
3. Do what their page says is left, such as [Cloudflare's sign-in list](accounts.md#who-gets-in).

They sign in at the foot of any page and land on Cards to check. Nothing else on the desk opens for them. Neighbor cards start closed for every role except Administrator, the board's and "Look only" included.

If no one has the role, reports still hide things and wait. Administrators see them on the desk's front page and in the menu.

## Emails

All of them say only that something is waiting and where to read it, never who wrote or what:

- to someone a neighbor wrote to, once until they've read it
- to someone whose words came down
- to the people who check reports, when the first one comes in

They use the same sender as [sign-in](signin.md#settings) and the hourly limit in `NOTICE_HOURLY_LIMIT`, counted apart from other emails.

## What is kept, and for how long

| What | Until |
| --- | --- |
| A card | Its owner deletes it. A year after someone is no longer linked to a home, it goes by itself |
| A post | Its last day, or when its owner takes it down |
| A conversation | A year after the last message, or when either person deletes their card |
| A report, with a copy of the words | 90 days after it was settled |
| Who was stopped | Someone lets them back |

**Delete my card** removes the card, its posts and its conversations at once. A report that's still waiting stays until someone settles it, so nobody can delete the evidence. Cloudflare's own [history of the database](running.md#undoing-a-mistake-from-the-last-few-days) and any [backup](running.md#backups) made before still hold it until they run out or are deleted, so tell people that if they ask.

What the person checking reports decides goes in the audit log by record number, without the words. The Worker's log has only the step and whether an email went out.

A lawyer or a court could still ask the association for any of it, as with any records on its site.

## For developers

- `src/neighbors.ts` reads and writes the records (migration 0032). `circle()` loads everyone's cards as one person may see them, and every page goes through it, so a hidden line, a hidden person or a reported card is left out in one place.
- `src/neighbor-words.ts` has the interests, the search and what gets turned away. `src/quilts.ts` draws the quilts as one picture at `/neighbors/quilts.svg`.
- `src/neighbor-routes.ts` has the addresses, `src/pages-neighbors.ts` and `src/pages-neighbor-desk.ts` the pages, and `src/neighbor-mail.ts` the emails.
- There's no script on these pages. Buttons such as **Add** and **Show my latest changes here** send the form and get the same page back, with nothing saved.
- The demo's neighbors are in `demo/neighbors.ts`.
