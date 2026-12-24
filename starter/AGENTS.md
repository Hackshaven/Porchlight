# Notes for people and AI agents working in this repository

- This is the private settings repository of a real community. Never copy anything from it into the public Porchlight repository: no names, streets, people, domains or document text.
- No owner names, balances, case details, phone numbers or emails of residents, ever. Records belong in the app's database, not in git.
- No secrets in any file. `HANDOFF.md` says where each one is kept.
- Merging to main puts the site live. Work on a branch and open a pull request. A person merges it.
- Don't add an address under `routes` before Cloudflare Access is in front of it.
- Run `scripts/preview.sh --check` before you commit a change to `pack/`.
- Every rule in the pack needs a `source`: the document and section it comes from.
