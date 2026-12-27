# Security

What the app does to keep records safe, what you turn on yourself, and how quickly to act when something needs fixing. To report a problem in Porchlight, see [SECURITY.md](../SECURITY.md).

## Settings to turn on

Most of a site's safety is in its accounts. Anyone who can open the Cloudflare account can read every record, whatever the app does.

| Turn on | Where | Why |
| --- | --- | --- |
| Two-factor authentication for each person | [Cloudflare](https://developers.cloudflare.com/fundamentals/user-profiles/2fa/), GitHub, and the email address each account belongs to | A password alone shouldn't open the records. Give each account two methods, and keep the backup codes where a second person can reach them |
| Two-factor for the whole account | Cloudflare: **Manage account**, **Members**, **2FA Enforcement**. Do it after everyone has theirs on, so nobody is locked out | New members need it too |
| Always Use HTTPS, and a Minimum TLS Version of 1.2 | Cloudflare: the domain, **SSL/TLS**, **Edge Certificates** | Nothing travels in the clear, or with an old kind of encryption. The app sends plain `http` visits to `https` too, but Cloudflare does it sooner |
| [HttpOnly](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/) on the staff sign-in | Zero Trust: **Access controls**, **Applications**, your application, **Advanced settings**, **Cookie settings** | No script on a page can read the sign-in |
| One [rate limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) | Cloudflare: the domain, **Security**, **Security rules**, **Create rule**, **Rate limiting rules**. Block an address for 10 seconds after 100 requests in 10 seconds, on every page | One busy script can't slow the site down for everyone. The free plan has one rule, with those times |
| Turnstile and `FORM_LIMIT` | [requests.md](requests.md#spam-guards) | Forms are for people |
| A rule for `main` | GitHub: **Settings**, **Rules**, **Rulesets**. Ask for a pull request and a green check, and block force pushes. A private repository needs a paid plan for this | Merging to `main` puts a change live, so nobody should skip the check |
| Alerts about outside packages | GitHub: **Settings**, **Advanced Security**, **Dependabot alerts** | GitHub writes to you when a package you use has a known weakness |

**The deploy key.** Make it for this account and this domain only, give it an end date, and write the date in `HANDOFF.md`. Any branch of the repository can use a repository secret, so give access only to people you would give the records to.

**When someone leaves**, follow [running.md](running.md#people-coming-and-going).

## Sign-in limits

These are for owners and residents, who sign in with an emailed code. Staff sign in through Cloudflare Access, which has its own limits.

| Limit | What happens after it |
| --- | --- |
| A code and its link last 10 minutes and work once. From an address's twelfth email in a day the link lasts an hour | The page offers a new one |
| Five wrong codes for one email | That email's code stops |
| 20 wrong codes for one address in a day | Only the link in an email signs that address in, until the day has passed |
| Three emails to one address in 10 minutes, and 12 in a day | The page says to use the newest email. After 12, one an hour |
| 40 emails an hour for the whole site (`SIGNIN_HOURLY_LIMIT`) | After three quarters of them, only people who have signed in before get one, and people new to the site wait an hour |

**Nobody can lock someone else out.** Typing wrong codes for an address turns off its codes, not its links. Asking for many emails to it still leaves that person with a working link in the newest one. [signin.md](signin.md#limits) has the details.

A sign-in lasts 30 days in one browser. **Sign out everywhere** on Your home ends them all, and staff can do the same from the person's page on the desk.

## How soon to fix a weak package

Porchlight uses few outside packages, and only one of them, `postal-mime`, which reads forwarded email, runs on the server. The editor, the map and the PDF reader run others in the browser. `npm audit` lists known weaknesses in all of them.

These are goals, for Porchlight and for a community's site. They aren't promises.

| How bad it is | Aim to have the fix live within |
| --- | --- |
| Critical | 7 days |
| High | 30 days |
| Anything else | The next version |

For a community's site, that means moving `porchlight.ref` to the version with the fix ([running.md](running.md#updating-porchlight)). If a fix isn't out yet, turn off the part that uses the package until it is.

## What is checked on every change

- the tests, a type check, and a build of the demo and of a made-up community
- every page of the demo against WCAG 2.2 A and AA ([demo.md](demo.md#screenshots))
- that no real community's details are in any file, in any version of it, or in a commit's message (`npm run deny-check`)

The steps GitHub runs are pinned to exact versions, so a change to one of them can't reach a site by itself. To update one, look up the new version's commit on its Releases page and change it in every workflow.

## What the log says

Each line is a few words of JSON in the Worker's log (Cloudflare: **Workers & Pages**, the Worker, **Observability**). It never holds a name, an address or what someone wrote.

| Line | What happened |
| --- | --- |
| `"event":"desk","step":"refused"` | Someone was turned away from the staff desk. `reason` is `not-staff`, `role` (their role leaves that part closed) or `read-only`. `part` is the part of the desk |
| `"event":"form","step":"refused"` | A form came from another site |
| `"event":"signin"` | A step of a sign-in: `sent`, `signed-in`, `signed-out-everywhere`, `send-failed`, or the limit that stopped it: `limited`, `many`, `known-only` |
| `"event":"neighbors"` | An email about [neighbor cards](neighbors.md) went out, or didn't. `kind` is `message`, `note` or `report`, and never whose |
| `"event":"mail"` | A step for [the board's shared email](mail.md): `kept`, `copy`, `note` and `out` are the usual ones, with `ok` and the reason when it failed. `automatic` and `came-back` were dropped, and `day-full` means the day's limit was reached. Never whose, or what it said |
| `"event":"visits"` | A [visit](visits.md) couldn't be counted. The page opened all the same. One now and then is nothing; many means that counting has stopped |
| `"event":"http"` | A visit came over plain `http` |

A handful of refusals is normal: links get shared, and roles change. Many in an hour, from no one you know of, is worth a look at who is on the sign-in list.

## If records may have gotten out

1. **Close the door.** In Zero Trust, edit the application so its address has no path. That puts the sign-in in front of everything. If a key got out, delete it in Cloudflare.
2. **Sign people out.** In the Access application, [**Revoke existing tokens**](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#revoke-user-sessions) ends every staff sign-in.
3. **Write down what you know**: when it started, what could be read, and who noticed. Save the logs too, because Cloudflare keeps them [7 days at most](https://developers.cloudflare.com/workers/observability/logs/workers-logs/#limits).
4. **Call the association's attorney** about who has to be told and how soon. Many states set a deadline.
5. If the cause is in Porchlight, [report it privately](../SECURITY.md).
