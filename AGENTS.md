# Notes for contributors and AI coding agents

- This repo is public. Never add a real community's name, streets, addresses, people, phone numbers, email domains, documents or screenshots. Use the Maple Commons demo, `example.org` addresses and 555-01xx phone numbers.
- Community content belongs in a community pack in a private settings repo, never here. If a feature needs community data, add a field to the pack format (`src/types.ts`, `src/validate.ts`, `docs/pack-format.md`) and a made-up value to `packs/demo/`.
- Records about people (owners, requests, votes, balances) belong in D1 or R2 at runtime, never in files.
- AI features draft; people decide. Nothing the AI writes is sent, approved or recorded as a decision without a person pressing the button.
- Run `npm test` and `npm run types` before every commit. Run `npm run deny-check -- --list <path to your private list> --history` before pushing.
- Pages must stay accessible: real links and buttons, labels on inputs, 44 px touch targets, AA contrast.
- After a change to how pages look, check the Screenshots result on the pull request. Add new pages to `PAGES` in `scripts/screenshots.ts` (docs/demo.md).
