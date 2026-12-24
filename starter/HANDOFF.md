# If someone else has to run this site

Fill this in before the site is used, and look it over each time the board changes. It says **where** each password and key is kept. Never write one down here.

The rest of what you need is in Porchlight's [docs/running.md](https://github.com/hackshaven/porchlight/blob/main/docs/running.md).

## Who can get in

At least two people should be able to open each of these.

| What | Address or name | Who can open it |
| --- | --- | --- |
| This repository on GitHub | | |
| The Cloudflare account | | |
| The email address the Cloudflare account belongs to | | |
| The domain, and where it's renewed | | |

## Where each secret is kept

| Secret | Where it is | What it's for | How to replace it |
| --- | --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | This repository: Settings, Secrets and variables, Actions | Lets a merge put the site live | Make a new one in Cloudflare (Manage account, Account API tokens), paste it over the old one here, then delete the old one there |
| `STAFF_EMAILS` | Cloudflare: Workers & Pages, the Worker, Settings, Variables and Secrets | Who can open the staff desk | Type the whole list again. Cloudflare never shows the old one, so keep the list below up to date |
| `TURNSTILE_SECRET`, if it's on | The same place | The check that a visitor is a person | Turnstile in Cloudflare, the widget, Settings, rotate the secret |

## Who is on the staff desk

Names and roles only. The emails themselves are in the secret above and in the Access policy.

| Person | Role | Whole desk or requests only | Since |
| --- | --- | --- | --- |
| | | | |

## What it costs

| What | How much | Whose card | Renews |
| --- | --- | --- | --- |
| The domain | | | |
| Cloudflare | | | |

## Backups

Last one made on: 
Kept at: 
Last time someone tried putting one back: 
