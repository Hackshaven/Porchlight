# Running a Porchlight site

For whoever looks after a community's site, or has just been handed one. It assumes a site set up the way [setup.md](setup.md) describes: a private settings repository on GitHub, and an account on Cloudflare. Your settings repository's `HANDOFF.md` says who can get into both, and where each secret is kept.

**The short version.** Nothing needs doing day to day. Every month or so, make a backup. When Porchlight has a new version you want, change one line. When someone joins or leaves the board, change two lists.

## Changing something

- **Words people edit on the site** (questions and answers, projects, contracts, minutes) are changed on the staff desk. They're live at once.
- **Everything else about the community** is in the settings repository. Make a branch, change the file, and open a pull request. GitHub's website is enough for a small change: open the file, press the pencil, and choose to propose the change. When the check is green, merge, and it's live a few minutes later.

If the check fails, nothing has changed on the site. Open its log: a problem in the pack is named in plain words.

## People coming and going

An administrator does both on the site, at **Staff desk, Accounts and roles**. [accounts.md](accounts.md) explains the roles and what happens when you take someone's access away.

- **Adding someone:** choose **Add someone**, then follow what their page says is left to do. Without [a key for Cloudflare's sign-in list](accounts.md#letting-the-site-keep-the-sign-in-list), that is adding their address there by hand: Zero Trust, **Access controls**, **Policies**, the policy that lets staff in.
- **When someone leaves:** open their page and take their access away. The desk closes to them at once. Without the key, take them off Cloudflare's list too.

**The people in the settings are the way back in.** `STAFF_EMAILS` (everything) and `REQUEST_STAFF_EMAILS` (requests and nothing else) are on the Worker: **Workers & Pages**, the Worker, **Settings**, **Variables and Secrets**. The site can't change them. Cloudflare never shows the current value, so you type the whole list again. Keep it to one or two people, and check it when the board changes.

Someone already signed in can still see pages outside the desk until that sign-in ends, unless you edit the Access application and choose **Revoke existing tokens**, which signs everyone out. Then:

- Any live calendar link they made has stopped by itself. A link they made for someone else needs a new one, at `/desk/board/calendar/links`.
- If AI agents are on, take them off that application's policy too ([agents.md](agents.md)).
- If they could open the Cloudflare account or the GitHub repository, remove them there, and replace the deploy key.
- Their inbox in the board room stays private to their address. Ask them to file what the board needs before they go.

## Updating Porchlight

A new version reaches your site only when you say so.

1. Read [CHANGELOG.md](../CHANGELOG.md) from your version to the new one. Each version says if there is anything to do by hand.
2. In your settings repository, change `porchlight.ref` to the new version, such as `v1.1.0`, in a pull request.
3. When the check is green, merge. The database gets any new tables first, then the new code goes live. If the first part fails, the old version stays up.
4. Open the site and the desk. **Accounts and roles** on the desk says at the foot which commit of Porchlight the site runs, and its date.

To look before you merge, run `scripts/preview.sh` on the branch.

**Version numbers.** The last number goes up for fixes, and the middle one for new features. Neither needs anything from you. The first goes up when a pack, a setting or an address changes in a way you have to act on, and the changelog says how.

### Going back

Put the old version back in `porchlight.ref` and merge. That works because a newer database only ever has more in it than the old code looks for, never less.

If the site is down and you can't wait for that, open the Worker in Cloudflare, go to **Deployments**, and choose **Rollback** beside an earlier one. It takes seconds. Change `porchlight.ref` afterwards too, or the next merge brings the new version back.

## Moving to another address

A site often starts at an address such as `app.example.org`, behind the sign-in, and moves to `example.org` when it opens to owners. The old address can stay and forward, so links in emails already sent keep working.

In `wrangler.jsonc`, in one pull request:

- `routes`: add the new address beside the old one. Keep the old one.
- `SITE_URL`: the new address, such as `https://example.org`.
- `OLD_HOSTS`: the old address, and any other that should forward, such as `app.example.org, www.example.org`. Put the address the site had first at the front, and keep it there if you move again. Calendar events carry that name in their ids, so calendar apps know them as the same dates.

If your pack has the helper as a download, give `assistant.skill.version` a new day too, so people hear about the copy with the new address.

Then, in this order:

1. **See what the new address does today.** In Cloudflare, look under **DNS** and **Rules** for the domain. If something else is there, such as another website, make sure it can go: the deploy replaces that name's address records. Turn off any redirect rule for the new address, or visitors go around in circles. If that rule was a permanent one (301), change it to a temporary one (302) as early as you can. Browsers can remember a permanent one long after it's gone.
2. **Put the sign-in in front of the whole new address.** Add it to the Access application you already have, so `ACCESS_AUD` stays right.
3. **Add the new address to the Turnstile widget**, if you use one. Without it, every form at the new address says the check didn't finish.
4. **Merge.** When the check is green, sign in at the new address and look around, and open an old link to see it forward.
5. **Open it,** if this is the day. In the Access application, set the new address's **Path** to `desk`, and take the old address out. It only forwards now, so it needs no sign-in.

To close it again, clear that path. The sign-in is back in front of the whole new address. The old address still gives anyone `/calendar.ics` and `/faq.md`, so calendars people follow keep working. If those have to close too, put the old address back in the application.

The old address answers three things itself and forwards the rest: `/calendar.ics`, `/feed/board/` and `/faq.md`. Calendar apps and people's AI helpers fetch those on their own, and some don't follow a site that moves. A form someone left open at the old address isn't sent, and says where to go. Everyone signs in again at the new address. Keep the old address in `routes` and `OLD_HOSTS` for as long as anyone might have it.

## Backups

The questions, requests, minutes and everything else people typed live in one database, and the photos and PDFs in one bucket. The settings repository has none of it.

**Cloudflare keeps the last 7 days** of the database (30 days on Workers Paid), to the minute. That covers a mistake you notice quickly. It doesn't cover a mistake you notice late, a deleted database, or losing the account. For those, make a copy of your own.

### Making one

You need a computer with the preview working (`scripts/preview.sh`) and a sign-in to the association's Cloudflare account. On Windows, type these in Git Bash.

```sh
cd my-settings/app
npx wrangler login    # once
npm run backup -- --remote --config ../wrangler.jsonc --out ../backups/2027-01-31.sql
```

With photos and PDFs on, add `--files ../backups/files --bucket <the bucket's name>`. Files already in that folder aren't fetched again.

**The copy names people and says what they asked for.** Keep it somewhere private that the board controls, encrypted if you can, and delete old ones when your records policy says to. The starter's `.gitignore` keeps `backups/` out of git.

It leaves out what comes back by itself: the documents, which a deploy loads from the settings repository, the weather, and who is signed in. If the site [counts visits](visits.md), the copy has every day that is over, and not today's.

### Undoing a mistake from the last few days

```sh
npx wrangler d1 time-travel restore DB --config ../wrangler.jsonc --timestamp 2027-01-31T08:00:00-07:00
```

This puts the whole database back to that minute, so everything anyone did since is gone. Make a backup first. The command also prints a bookmark, and restoring to that undoes it.

### Putting a backup back

Always into a new, empty database, so the old one is still there if something goes wrong.

1. In Cloudflare, make a new D1 database.
2. Put its name and id in `wrangler.jsonc`, on a branch.
3. Fill it from your computer:

   ```sh
   cd my-settings/app
   npx wrangler d1 migrations apply DB --remote --config ../wrangler.jsonc
   npx wrangler d1 execute DB --remote --config ../wrangler.jsonc --file ../backups/2027-01-31.sql
   ```

4. Merge the branch. The site now uses the new database, and the same deploy loads the documents again.
5. If the bucket was lost too, make a new one, put its name in `wrangler.jsonc`, and send the files back:

   ```sh
   cd my-settings/app
   (cd ../backups/files && find . -type f) | sed 's|^\./||' | while read -r f; do
     npx wrangler r2 object put "<the bucket's name>/$f" --remote --config ../wrangler.jsonc --file "../backups/files/$f" < /dev/null
   done
   ```

**Try it before you need it.** Add `--local` in place of `--remote` in step 3, with an empty `.wrangler` folder, and `scripts/preview.sh` shows the site from your backup without touching the real one.

## When something breaks

| What you see | What it usually is |
| --- | --- |
| Cloudflare's sign-in says you have no access | Your email isn't in the Access policy |
| "Your sign-in doesn't open this page" | Your role leaves it closed. An administrator can change that at `/desk/accounts` |
| The Accounts page says the sign-in list couldn't be read | The key in `ACCESS_POLICY_TOKEN` ran out or was deleted. Roles still work. [Make a new one](accounts.md#letting-the-site-keep-the-sign-in-list) |
| No code comes | The email isn't in the policy (Access doesn't say so, to protect who is), or it went to spam |
| "This page is for the board and the manager" | You have no role on the Accounts page, and your email isn't in `STAFF_EMAILS`. If everyone gets this, the secret is gone, or `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` changed |
| A pull request's check is red | Open the log. The site hasn't changed |
| "Authentication error" while putting it live | The deploy key ran out or was deleted. Make a new one and paste it over `CLOUDFLARE_API_TOKEN` in the GitHub repository |
| The site is slow or shows a Cloudflare error page | [cloudflarestatus.com](https://www.cloudflarestatus.com/) first. Then the Worker's **Observability** page in Cloudflare |
| Requests say "not sent" beside an email | On Cloudflare's free plan, email reaches only addresses the account has checked ([signin.md](signin.md#setting-up-the-sending-domain)) |
| The AI helper shows passages and no answer | The day's free allowance is used up. It starts again at midnight UTC |
| The address doesn't open at all | The domain may have run out. Look at its renewal date in Cloudflare |

The app's log says what happened and never who: no names, addresses or text.

## Turning it off

- **Right now:** open the Worker in Cloudflare and remove the address from its domains. Everything closes at once, calendar links and other public paths included, and the records stay. The next merge puts the address back.
- **For a while:** take `routes` out of `wrangler.jsonc` and merge, then open the Worker in Cloudflare and remove the address from its domains if it's still there. The records stay.
- **For good:** make a backup, give the board its records, then delete the Worker, the database and the bucket in Cloudflare. A deleted database can't be brought back after a week. Keep what your records policy says to keep.

## Handing it over

Everything the next person needs is in four places: the settings repository, the Cloudflare account, the email address that account belongs to, and the domain. Fill in `HANDOFF.md` while things are calm. Then ask the person who would take over to use it to open each place and to make a backup, while you're there to help.
