# Accounts and roles

**Staff desk, Accounts and roles** (`/desk/accounts`) is where a board decides who gets onto the staff desk and what each person can do there. Administrators add someone, give them a role, and take the access away again, without opening Cloudflare's settings each time.

Residents have [their own sign-in](signin.md) and aren't part of this.

## Getting to the desk

- **Board and manager sign-in** is at the foot of every public page, and at the end of the menu on a phone. Everyone sees it, and it opens only for people with access.
- **Your home** has an **Open the staff desk** button for someone whose email opens the desk. The desk still asks for its own sign-in.
- **The staff menu** is one list with every page of the desk, the board room's pages included, in groups: owners, the board room, money, the website, the neighborhood and settings. Each person sees only the pages their role opens. A wide window has it down the side of every staff page. A phone has it behind **Menu** at the top, the same button residents use. Under the list are who is signed in, **Sign out** and **Main site**, which goes back.

### The first visit

The first time someone opens the desk, a band at the top offers a short tour of what their role opens. **Help**, beside Home in the menu, has the steps for each of those parts, and **Help with this page** at the top of a page goes to the right one ([help.md](help.md)).

### The front page

After signing in, everyone lands on `/desk`, which is **Home** in the menu. It has the same shape for each person, and only the parts their role opens:

| Who | What's first | Below it |
| --- | --- | --- |
| Someone whose role opens the board room | "7 things need the board": a card for [everything that waits](board.md#what-it-shows), late first | Open requests, what's coming up, what changed this week, open projects. On a site that takes [people's own AI agents](agents.md#connecting-an-agent), a card about connecting one, until they have or put it away |
| Anyone else, such as a community manager | "3 things need you": only what their role can do something about, such as a request nobody has answered, a report that's due or a meeting without a packet. For a manager, [the questions the board has sent](reports.md#the-managers-side) come first | Open requests, board meetings and how far each packet is, the next reports, and what else is open to them |

A part with nothing in it says so in one line. Someone whose role opens one part of the desk, such as the review committee, goes straight to it.

## Who gets in

Two questions are asked at the door, by two different doorkeepers:

1. **Who are you?** Cloudflare Access asks before the desk opens, and lets in only people on its sign-in list.
2. **What may you open?** Porchlight answers from its own records, on every click.

So someone needs a place on the list and a role. The page always sets the role. It can keep the list too, if you [give it a key for that one list](#letting-the-site-keep-the-sign-in-list). Without one, it says which address to add and where.

**The people in the settings come first.** `STAFF_EMAILS` opens everything, and `REQUEST_STAFF_EMAILS` opens [requests and nothing else](requests.md#requests-only-sign-ins). The page shows these people and can't change them. That is on purpose: whatever happens on the page, someone who can open the Cloudflare account can always get back in. Keep one or two people there and add everyone else on the page.

## Roles

A role gives each part of the desk a level: **Closed**, **Look**, or **Look and change**. A site starts with five:

| Role | What it opens |
| --- | --- |
| Administrator | Everything, and this page. It can't be changed, and it opens parts of the desk added later |
| Board member | Everything except this page and what neighbors report |
| Community manager | Requests, without the ones sent to only the board. Meetings and packets, and the manager's reports. Can look at money. For the company that writes the reports and puts the packet together |
| Review committee | Architectural reviews |
| Look only | Reads everything except this page, what neighbors report and requests sent to only the board. Changes nothing |

Change any of them except Administrator, add your own, or start a new one from one you have. A change counts from the next click of everyone who has the role. A role nobody has can be deleted.

What the parts are:

| Part | What's in it |
| --- | --- |
| Requests | The list at `/desk/requests`, each request with its files, contact details and internal notes |
| Requests sent to only the board | Open or closed. Closed, these [aren't there](requests.md#only-the-board): not in a list, not on the map, not in an email |
| Architectural reviews | [The review screen](reviews.md), past decisions and letters, with the files sent with an application |
| People and homes | Who has signed in, and which home is theirs |
| Questions and answers | [The answers](answers.md) the site gives |
| News and dates | [Announcements and the residents' calendar](news.md) |
| Forms | [Forms](forms.md) with every answer |
| The board's map | [Pins, conditions](map.md) and where requests are |
| Board mail | Every email to and from [the board's shared addresses](mail.md). Whoever holds an address opens its mail without this |
| Neighbor cards | [What neighbors report](neighbors.md#checking-reports) about cards, posts and messages. A volunteer can have this and nothing else |
| Board room | The board's own work: [projects, calendar, decisions, minutes](board.md), [records](records.md), filed email and each person's inbox |
| Meetings and packets | When the board meets, and each meeting's [packet on one page](reports.md#a-packet-on-one-page). Without the board room, a meeting's page leaves out its notes, projects, decisions, minutes and filed email |
| The manager's reports | [The monthly financial and management reports](reports.md), and adding them. Without the part for contracts and questions, also [the questions the board has sent](reports.md#the-managers-side), and answering them, unless the role opens the board room too. Taking a report off the list also needs the board room, since the board checks each month against the ones before |
| Money | [Budget, dues, reserves, insurance and bank accounts](money.md) |
| Contracts and questions for the manager | [What each vendor charges](board.md#contracts), the manager included. What stands out in the reports, and [the questions](reports.md#questions-for-the-manager) before they're sent |

- **New parts start closed.** When an update adds a page, only administrators open it until someone gives it to a role.
- **Pages show only what the person may open.** The budget leaves out vendors' names and prices for a role without contracts, the money pages leave out [the board's notes](money.md) for a role that can only look at them and doesn't open contracts, the front page leaves out the board's projects for a role without the board room, and links to closed pages aren't shown.
- **A manager who already had the role keeps what it opened.** Before the board room was split into parts, Community manager opened requests alone. An update opens the rest only on a site where nobody has the role and nobody has changed it. Anywhere else, an administrator can open the parts on the role's page.
- **Accounts come only with Administrator**, because whoever gives out roles could give themselves any of them.

## Seeing the desk as a role

Not sure whether a role opens what its people need? Look for yourself. **See the desk as this role** is beside each role on the Accounts page, on the role's own page, and on the page of each person who has it.

- **You get the pages its people get**: the front page, the menu, the lists and what is left out of them. A page the role doesn't open is closed to you too. A bar at the top of every page names the role and has **Back to your own view**.
- **It's for looking only.** The buttons and forms are there, because that's part of what the role's people see, but nothing you press on the desk is saved. The page says so and changes nothing. That goes for a page you left open in another tab, too, after you go back.
- **It lasts until you go back or close the browser.** It's in that one browser. If someone deletes the role meanwhile, you see an empty desk until you go back. Nobody else sees a difference, and the person whose role it is isn't told.
- **What belongs to a person isn't shown.** A role's people may each have more than the role: [a shared address](mail.md) and its mail, or an [inbox](minutes.md) of their own. You see the role without the first, and your own inbox in place of the second.
- **Only administrators can.** Nobody else has the button, and a role can't be used to see more than your own. Where the site [counts visits](visits.md), the visit is counted as yours.

A change to a role counts right away, so you can change it, look, and change it again before you add anyone.

## Adding someone

1. Choose **Add someone**. Type the address they'll sign in with, and choose a role. A personal address is better than one several people share: the desk writes down who did what by address.
2. **Request emails** are a choice for each person. They get the ones their role opens, what neighbors report included, up to 10 people in all with the settings' lists. On Cloudflare's free plan, email reaches only [addresses the account has checked](signin.md#setting-up-the-sending-domain).
3. The next page says whether they can sign in yet, and has a message to send them. The site never writes to them by itself. Where the site [counts visits](visits.md), the message says that their days are counted by name.

If nobody but members of your Cloudflare account can sign in, turn on emailed codes once: step 2 of [Put the sign-in in front](setup.md#5-put-the-sign-in-in-front-then-open-the-address).

## Taking access away

Open the person's page and choose **Take their access away**.

- The desk closes to them at once, even if they're signed in.
- Their [live calendar links](board.md#live-calendar-links) stop, and mail to their [inbox address](minutes.md) is turned away. The same happens when a new role leaves out the board room.
- They come off Cloudflare's sign-in list if the site put them on it. Someone who was on it already may be there for another reason, such as a neighbor trying out the site, so the page asks.
- [Shared addresses](mail.md#giving-and-taking-back-an-address) they hold, such as `secretary@`, are taken back. Their old email stays.
- What they wrote stays, with their address on it. Their inbox stays private to them, so ask them to file what the board needs first.

Still by hand: the [AI agents](agents.md) application has a list of its own, though an agent can't read anything once its person's role is gone. If they could open the Cloudflare account or the GitHub repository, remove them there.

## What the page won't do

- **Lock anyone out by accident.** You can't change your own access, and the people in the settings can't be changed here.
- **Break the form's promise.** The request form promises some senders that the manager won't read their request. While there is such a request, the manager's address (from `community.json`) can't get a role that opens those. If there is none and you choose such a role anyway, the form stops offering "Only the board". The database checks this again as each one is saved, so a request and a role saved at the same moment can't get past it.
- **Overwrite someone else's change.** If two people edit the same person or role, the second save is turned away and shows the latest.

Every change is in the list near the foot of the page, with who made it and when.

## Which version the site runs

The last line of the page names the commit of Porchlight the site was built from, with its date and a link to it on GitHub. It's here because only administrators open this page. No other page of the site says it.

## Letting the site keep the sign-in list

This is optional. With it, adding someone and taking access away are one step each. It needs a key that can edit **one** Access policy and nothing else in the Cloudflare account.

1. **Find the policy.** In Cloudflare, open **Zero Trust**, **Access controls**, **Policies**, and the policy that lets staff in. It has to be a reusable policy with the action **Allow** that lists people under **Emails**. Copy its id.
2. **Make the key.** In Cloudflare, open [Account API tokens](https://dash.cloudflare.com/?to=/:account/settings/api-tokens), not the page of the same kind under your own profile: a key made there stops working if you leave. Choose **Create token**, then **Start from scratch**. For the scope, choose **Specified Access Policies** and pick that one policy. For the permission, choose **Individual Access Policy** with **Admin**. Leave out an end date and a limit on addresses.
3. **Give it to the site.** In `wrangler.jsonc`, set `ACCESS_ACCOUNT_ID` (the account's id) and `ACCESS_POLICY_ID` (the policy's). On the Worker, add the key as a **Secret** named `ACCESS_POLICY_TOKEN`: **Workers & Pages**, the Worker, **Settings**, **Variables and Secrets**. Never put it in a file.
4. **Look at the page.** "The sign-in list" says that it keeps the list in step. If the key doesn't work, it says why.

What the site does with it: it reads the list when an administrator opens the page, adds one address or takes one off, and sends every other setting of the policy back as it was. Changes go one at a time, so two administrators can't undo each other's. It never empties the list, and never touches a policy that isn't an Allow policy. If Cloudflare doesn't answer, the role still counts and the page offers to try again.

**If the key got out,** someone could let more people past the first door, to the pages behind the sign-in that aren't the desk. The desk stays closed to them, because they have no role. Delete the key in Cloudflare, make a new one, and look over the list.

## For developers

- `src/roles.ts` has the parts of the desk, which address belongs to which part, and what a role's levels mean. An address that belongs to none is closed to everyone who doesn't open everything. `src/index.ts` checks it before any staff page runs.
- `src/accounts.ts` keeps `staff_accounts` and `staff_roles` in the database (migrations 0027 and 0028), and `signin_list_turn`, which lets one change to Cloudflare's list go at a time. `src/signin-list.ts` is the only code that talks to Cloudflare's API.
- A new page on the desk needs a line in `DESK_PAGES` or `BOARD_PAGES`, and a place in `PAGES` in `scripts/screenshots.ts`. `test/accounts.test.ts` then opens it with every role, and fails if a page links to one the role can't open.
- `asStaff` in `src/index.ts` puts the staff menu on every page of the desk, so a new page gets it without doing anything. To list a page in the menu, add a line to `groups` in `src/desk-menu.ts`. A new part of the desk also needs a line in `deskParts` in `src/pages-requests.ts`.
- The front page is `src/desk-home.ts` (what waits) and `src/pages-desk-home.ts` (the page). Each card is a `Need` with a link, and `isFor` in `src/board.ts` drops the ones whose link the person can't open or, outside the board room, can't do anything about.
- `src/preview.ts` is the desk as another role. `src/index.ts` swaps the person for the role before any staff page runs, so a new page gets it without doing anything, and turns away every form. A page whose script saves without a form has to look at `user.preview`, as the map does.
- Hiding a link isn't enough. If a page shows something from another part, such as a request on the map, leave it out of the query for people who can't open that part.
