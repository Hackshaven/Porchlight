# Your Community's settings for Porchlight

This private repository holds everything that makes [Porchlight](https://github.com/hackshaven/porchlight) about Your Community. The app's code is public and lives there. Nothing in here should be copied there.

| Path | What it is |
| --- | --- |
| `pack/` | The community pack: names, colors, contacts, questions and answers, and any extras. Every field is in Porchlight's [docs/pack-format.md](https://github.com/hackshaven/porchlight/blob/main/docs/pack-format.md) |
| `wrangler.jsonc` | Cloudflare settings: the address, the database and which extras are on. No secrets |
| `porchlight.ref` | The Porchlight version this site runs |
| `HANDOFF.md` | Who can get in, where each secret is kept, and what to do when something breaks. **Fill it in before the site is used** |
| `deny-list.txt` | Words that must never reach the public Porchlight repository. Only needed by someone who works on both |
| `scripts/preview.sh` | Shows the site on your own computer |
| `.github/workflows/deploy.yml` | Checks every pull request, and puts the site live when main changes |

Records about people (requests, owners, minutes, files) are never in here. They live in this community's own Cloudflare account.

- **Setting up:** follow Porchlight's [docs/setup.md](https://github.com/hackshaven/porchlight/blob/main/docs/setup.md).
- **Changing something:** open a pull request. When its check is green, merge it, and it's live a few minutes later.
- **Updating Porchlight, backups and fixing trouble:** [docs/running.md](https://github.com/hackshaven/porchlight/blob/main/docs/running.md).
