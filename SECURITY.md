# Security

Please report a security problem privately through GitHub's "Report a vulnerability" button on the Security tab of this repository, not in a public issue.

Fixes go into the newest version. When an outside package has a known weakness, the goal is to fix a critical one within 7 days and a high one within 30 ([docs/security.md](docs/security.md#how-soon-to-fix-a-weak-package)). That is a goal and not a promise: Porchlight is free and comes [without a warranty](README.md#license). Things that matter most:

- anything that lets someone see a request, a file, an inbox or a board page that isn't theirs, or change one;
- a way past the staff sign-in, a resident's emailed code, or a request's private link;
- anything that makes the AI helper repeat records it shouldn't have, or act on instructions hidden in a document or a request;
- anything that could let one community's pack, records or files show up for another, or for the public;
- anything that lets a page run script or load content the security headers are meant to block;
- a way for real community details to get into this public repository past the deny-list check.

If you run Porchlight for a real community, keep your community pack, deny list and secrets in your own private repository. Never put them here.
