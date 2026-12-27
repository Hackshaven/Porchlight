# Setting up Porchlight for your community

This guide takes a community from nothing to a working site: first on your own computer, then on the internet with only your board able to open it, then open to owners. The site runs in an account your association owns.

**Who it's for.** Someone comfortable typing commands in a terminal and using GitHub, or working with an AI coding agent that is. Everyone else on the board only needs a browser. The first two steps need no accounts and cost nothing, so you can show the board something before you decide.

**What it costs.** A web address is usually $10 to $20 a year. Cloudflare's free plans cover the rest for most associations. You need Workers Paid, $5 a month, once you email people outside the board, such as sign-in codes for owners. Cloudflare asks for a card for its sign-in and file storage products even on their free plans.

**What your association takes on.** Porchlight is free and comes as it is, with no warranty ([license](../LICENSE), sections 7 and 8). You run your own copy, so your association is responsible for the site: the records in it and who can open them, backups, what the pages and the AI helper say, and every legal deadline. The deadlines and lists in a law pack are a starting point, not legal advice. Have your association's attorney check them before you rely on them.

**How sure this is.** Steps 1 and 2 were followed on a clean copy in December 2026. The Cloudflare steps come from a site that runs this way and from Cloudflare's own documentation, but nobody has yet followed them from the start on a new account. Dashboards move things around, so if a button isn't where this says, look nearby, and please open an issue.

## 1. See it on your own computer

You need [git](https://git-scm.com/downloads) and [Node](https://nodejs.org/) 22.18 or newer. On Windows, type the commands in **Git Bash**, which comes with git, and not in PowerShell.

```sh
git clone https://github.com/hackshaven/porchlight.git
cd porchlight
npm install
npm run new-community -- ../my-settings \
  --name "Maple Commons Owners Association" \
  --short "Maple Commons" \
  --place "Example City, Colorado" \
  --time-zone America/Denver \
  --law us-co
cd ../my-settings
scripts/preview.sh
```

Use your own community's names. Leave out `--law` unless you're in a state with a folder in [`packs/law`](../packs/law); [step 9](#9-if-your-state-isnt-there-yet) says what that changes. Then open http://localhost:8787, and the staff desk at http://localhost:8787/desk. Nothing you do there leaves your computer. Press Ctrl+C to stop it.

`my-settings` is now your community's **private settings folder**. Everything that makes the site yours is in it, and none of it ever goes in the public Porchlight repository.

## 2. Make it yours

Everything about your community is in `my-settings/pack`. Start with the first two, and add the others when you want what they do. [pack-format.md](pack-format.md) explains every field, and [`packs/demo`](../packs/demo) has a full example of each file to copy from.

| File | What to put in it |
| --- | --- |
| `community.json` | Your kinds of homes, the manager's name, email and phone, and what to do in an emergency |
| `faq.md` | The questions owners ask most, each with the document and section the answer comes from. Later you edit these on the site |
| `theme.json` | Your colors, for light and [dark](pack-format.md#light-and-dark) pages. Check that text is easy to read on each background, with a [contrast checker](https://webaim.org/resources/contrastchecker/). Take `dark` out to have light pages only. It can name [fonts of your own](pack-format.md#fonts) too |
| `logo.svg` | Your logo, if you have one |
| `maintenance.json` | Who looks after each part of a home. This makes the "Who fixes this?" page |
| `library.json`, `library/` | Your public documents, so people can search them ([library.md](library.md)) |
| `forms.json`, `reviews.json` | Online forms, and a screen for reviewing exterior changes ([forms.md](forms.md), [reviews.md](reviews.md)) |
| `board.json` | The board room. The starter turns it on with ordinary columns ([board.md](board.md)) |

After a change, run `scripts/preview.sh` again. `scripts/preview.sh --check` only checks the files, and says what's wrong with them in plain words.

**Never put anything about a person in the pack**: no owner names, balances, requests or votes. Those go in the site's own database.

## 3. Get an account the association owns

Use an email address that belongs to the board, not to one person, so the site outlives whoever set it up.

1. **Cloudflare account.** [Sign up](https://dash.cloudflare.com/sign-up), turn on two-factor authentication, and add a second person under **Manage account**, **Members**.
2. **Web address.** Buy one under **Domain registration**, or [move yours to Cloudflare](https://developers.cloudflare.com/fundamentals/manage-domains/add-site/). If the association already has a website, this site can use a part of the same address, such as `app.example.org`.
3. **Database.** Under **Storage & databases**, **D1 SQL database**, create one named like `maple-commons-records`. Pick the location nearest you, because it can't be changed later.
4. **Copy the two ids** into `my-settings/wrangler.jsonc`: the account's id (on its overview page) as `account_id`, and the database's id as `database_id`. They aren't secret. Check that `name` and `database_name` match what you want.

## 4. Put it live with the door closed

The site goes up without an address first, so nobody can reach it until the sign-in is in front.

1. **Make a private repository** on GitHub for `my-settings`, with nothing in it. Give a second person access under **Settings**, **Collaborators**.
2. **Make a key for it.** In Cloudflare, go to **Manage account**, **Account API tokens**, **Create Token**. Under **Permission policies**, open **Custom** and choose **Edit Cloudflare Workers**. Add **D1**, **Edit** if it isn't on the list. Limit it to this account and this domain.
3. **Give the key to GitHub.** In the repository, go to **Settings**, **Secrets and variables**, **Actions**, **New repository secret**. Name it `CLOUDFLARE_API_TOKEN` and paste the key. Don't keep another copy: you can always make a new one.
4. **Send your settings up:**

   ```sh
   cd my-settings
   git init -b main
   git add .
   git commit -m "Our settings for Porchlight"
   git remote add origin https://github.com/your-name/my-settings.git
   git push -u origin main
   ```

The **Actions** tab shows "Check and deploy" running. When it's green, the site is in your Cloudflare account, its database has its tables, and no address leads to it.

From now on, change things with a pull request: a branch, a green check, then merge. Merging is what puts a change live.

## 5. Put the sign-in in front, then open the address

[Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/) asks people to prove their email before they see anything. The staff desk always needs it. While you're trying the site out, put it in front of everything.

1. **Turn on Zero Trust** in the Cloudflare dashboard. Pick a team name and the Free plan, which covers 50 people.
2. **Let people sign in with an emailed code.** Go to **Integrations**, **Identity providers**, **Add new identity provider**, **One-time PIN**. A new account starts with only Cloudflare's own sign-in, which turns away everyone who isn't a member of the account.
3. **Make the application.** Go to **Access controls**, **Applications**, **Create new application**, **Self-hosted and private**, **Add public hostname**. Type the address you want, such as `app` and your domain, and leave the path empty. Add a policy with the action **Allow** that includes **Emails**, and list the people who may try it.
4. **Tell the app about it.** In `wrangler.jsonc`:
   - `ACCESS_TEAM_DOMAIN`: `https://` and your team's domain, such as `https://maple-commons.cloudflareaccess.com` (under **Settings** in Zero Trust)
   - `ACCESS_AUD`: the application's Audience (AUD) tag, from its settings
   - `routes`: take the `//` off the front, and put in the same address as in the application
5. **Say who has the keys.** In **Workers & Pages**, open your Worker, then **Settings**, **Variables and Secrets**, **Add**. Choose the type **Secret**, name it `STAFF_EMAILS`, type your email and one other person's with a comma between them, and press **Deploy**. These two open everything, and nobody can lock them out from the site. You add everyone else on the site, once it's open.
6. **Turn on Always Use HTTPS** for the domain, under **SSL/TLS**, **Edge Certificates**. On the same page, set **Minimum TLS Version** to 1.2.
7. **Merge the change to `wrangler.jsonc`.** The address works a few minutes after the check is green.

Do these in order. An address with no application in front of it is open to anyone.

## 6. Check the door before you use it

- Open the address in a private window. You should see Cloudflare's sign-in, and nothing of your site.
- Sign in with an email that isn't on the list. No code should come.
- Sign in with one that is. The site opens, and so does `/desk`.
- Send a test request from the site, then answer it from the desk.
- Add everyone else who works on the desk at **Staff desk, Accounts and roles**: directors, the manager, a review committee. Each gets a role that says what they open ([accounts.md](accounts.md)).

If `/desk` says it's for the board and the manager, your email is missing from `STAFF_EMAILS` and has no role, or `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` isn't right.

## 7. Before anyone else uses it

- [ ] The board has agreed to use it, and to who answers requests and how soon.
- [ ] Someone has read every answer in "Questions" against the documents.
- [ ] Someone has read [the "Your privacy" page](privacy.md#before-you-publish-it) on the site itself, and it's true. It's linked at the foot of every page.
- [ ] `HANDOFF.md` in your settings folder is filled in, and two people can get into everything on it.
- [ ] Everyone who can open the Cloudflare account has two-factor authentication on. Anyone in there can read every record, the private inboxes in the board room included.
- [ ] The other settings in [security.md](security.md#settings-to-turn-on) are on.
- [ ] You have made a backup and tried putting it back ([running.md](running.md#backups)).
- [ ] The test requests are gone. The app keeps every request, so the easiest way is a fresh start: make a second, empty database, put its name and id in `wrangler.jsonc`, and merge.

## 8. Open it to owners

1. In Zero Trust, edit the application and set the **Path** of its address to `desk`. That keeps the sign-in in front of `/desk` and everything under it, and takes it away from the rest.
2. In a private window, check that the home page opens and that `/desk` still asks you to sign in.
3. Turn on the spam checks first if you can: [Turnstile](requests.md#spam-guards) asks visitors to prove they're people.

The app checks the staff sign-in itself too, so a mistake in Access can't open the desk.

If the site should also get a shorter address on this day, such as `example.org` in place of `app.example.org`, do both together: [Moving to another address](running.md#moving-to-another-address).

### Turning on more

Each of these is a few lines in `wrangler.jsonc`, where the starter has them ready to turn on.

| To get | You need | Guide |
| --- | --- | --- |
| Adding people to Cloudflare's sign-in list from the site | A key for that one list | [accounts.md](accounts.md#letting-the-site-keep-the-sign-in-list) |
| Photos and PDFs on requests and in the board room | An R2 bucket, kept private | [requests.md](requests.md#photos-and-pdfs) |
| Emails about requests | A domain set up for Email Sending. Workers Paid to reach people outside the board | [requests.md](requests.md#emails) |
| Owners signing in to see their requests and home | The same, and `signIn` in `community.json` | [signin.md](signin.md) |
| A check that visitors are people | A Turnstile widget and its secret | [requests.md](requests.md#spam-guards) |
| A calendar residents can follow in their own calendar app | `calendar` in `community.json` | [news.md](news.md) |
| Neighbor cards, small favors and messages between neighbors | The same as for signing in, `neighbors` in `community.json`, and someone to look at reports | [neighbors.md](neighbors.md) |
| How many people use the site and what they open | `visits` in `community.json`, and a word to the board and the manager, who are counted by name | [visits.md](visits.md) |
| Weather alerts on the home page | `weather.json` with `"alerts": true` | [news.md](news.md#weather-alerts) |
| The county's emergency posts, and a page that says who to call | `safety.json` | [safety.md](safety.md) |
| The weather now on the home page, and a banner that matches it | A nearby station in `weather.json`. For the banner, your art in layers | [banner.md](banner.md) |
| An AI helper that answers from your documents | `library.json`, `assistant` in `community.json`, and Workers AI | [ask.md](ask.md) |
| The same helper in people's own AI apps | `assistant.skill` in `community.json`, and notes in `skill/` if you need them | [ask.md](ask.md#the-helper-in-peoples-own-ai-apps) |
| Forwarded email, and minutes drafted from a recording | Email Routing on the domain, and Workers AI | [minutes.md](minutes.md) |
| Shared addresses for the board, such as `secretary@`, with everything kept | `mail` in `community.json`, Email Routing and Email Sending on one domain, and an R2 bucket. Workers Paid to answer people outside the board | [mail.md](mail.md) |
| The manager's monthly reports, the budget and reserves | `reports` in `board.json` | [reports.md](reports.md), [money.md](money.md) |
| A yearly list of what owners must get, and a records request log | `records` in `board.json` | [records.md](records.md) |
| Next year's budget, and what each home would pay | `reports` in `board.json`. The rules are written down in the app | [dues.md](dues.md) |
| Snow days and a climate page | `weather.json` | [climate.md](climate.md) |
| Links to the county's record of each home, and a monthly look for recorded sales | `property.json` | [property.md](property.md) |
| A 3D map | The `map/` folder, which takes real work to make | [map.md](map.md) |
| A director's own AI agent reading the board room | A second address with its own Access application | [agents.md](agents.md) |

## 9. If your state isn't there yet

Porchlight works anywhere. A **law pack** adds what one state's law says: how long an association has to answer a records request, what owners have to get each year, and what an association can't refuse. So far there is one, for Colorado.

Without one, leave `lawPack` out of `community.json`. Requests, the desk, forms and the board room all work. What's missing is the legal deadlines on records requests, the state's limits on the review screen, and the state's yearly list. Your own rules still count: `clocks.architecturalDecisionDays` in `community.json` starts a clock on exterior changes, and `records` in `board.json` can hold your own yearly list, with its `items` and `days` ([records.md](records.md#law-packs)).

To write one, copy [`packs/law/us-co`](../packs/law/us-co) to a folder such as `us-oh`, and replace every rule with your state's, each with the section of the law it comes from. Have your association's attorney read it. Then please send it as a pull request, because every community in your state can use it.

## Keeping it going

[running.md](running.md) covers updates, backups, new people on the board, and what to do when something breaks. [security.md](security.md) covers the settings that keep records safe, how soon to fix a weak package, and what to do if records may have gotten out.
