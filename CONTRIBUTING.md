# Contributing

Thank you for helping. Porchlight is for neighborhood associations run by volunteers, so clear and small beats clever.

## Reporting a bug

Open an issue with what you did, what you expected and what happened. Say which version you run: an administrator finds the commit at the foot of **Accounts and roles** on the staff desk. **Leave out anything from a real community**: names, addresses, screenshots with records in them. Show the problem on the [demo](docs/demo.md) if you can.

Report a security problem privately instead ([SECURITY.md](SECURITY.md)).

## Suggesting a change

For something bigger than a fix, open an issue first, so nobody builds what won't fit. A [law pack for your state](docs/setup.md#9-if-your-state-isnt-there-yet) is always welcome.

## Sending a change

1. Fork the repository, and make a branch.
2. `npm ci`, then `npm run dev` to see it run ([README.md](README.md)).
3. Make the change. A new feature comes with tests for it, and a fix comes with a test that fails without it.
4. `npm test`, then `npm run types`.
5. Add a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md), and bring the guides in `docs/` up to date.
6. Open a pull request that says what is better and how you checked it. Every check has to pass before it's merged.

[AGENTS.md](AGENTS.md) has the rules for the code, for people and AI coding agents alike. The first one matters most: this repository is public, so no real community's details ever go in it.

What you send is under the same [license](LICENSE) as the rest.
