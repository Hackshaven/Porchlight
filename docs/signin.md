# Resident sign-in and "Your home"

Owners and residents sign in with their email: no password, no app. The site emails a six-digit code and a link, and either one signs them in. Signing in is never needed to read the site or send a request.

Once signed in, `/me` ("Your home") shows:

- the person's requests, each with its status and next deadline, and a page to add details without the private link;
- a card for each home staff have linked them to: the kind of home, its paint scheme with color codes, and who looks after each part;
- a short form for their name and phone, used to fill in new requests;
- a link to the owner portal for dues and statements.

Staff still use Cloudflare Access for the desk. Resident sign-in doesn't use Access seats.

It appears when the community pack has `signIn` (see [pack-format.md](pack-format.md#communityjson)). Without the email settings below, the page says sign-in isn't turned on.

## How signing in works

1. The person types their email at `/signin`. The site records an attempt, emails a code and a link, and sets a short cookie in that browser. The page always says the same thing, whether or not the address has signed in before.
2. **The code** works only in the browser that asked for it: its hash includes that browser's cookie. Five wrong codes end the attempt.
3. **The link** works in any browser (handy when the email is opened on a phone). It opens a page with a **Sign in** button, so email security scanners that open links can't use it up.
4. Either one works once, for 10 minutes. Signing in starts a 30-day session in an `HttpOnly`, `Secure`, `SameSite=Lax` `__Host-` cookie.
5. **Sign out** ends the session on the server too, and so does signing in again in the same browser. **Sign out everywhere** on Your home ends every session the person has, and any code or link still waiting. Staff can do it for someone who lost a phone: **Staff desk → People → the person → Sign them out everywhere**. It's written to the audit log.

Only SHA-256 hashes of the code, the link, the browser cookie and the session are stored, so the database alone can't sign anyone in.

## Linking a person to a home

A new person can see only their own requests. Staff link them to a home on the desk: **Staff desk → People and homes → the person → Link to a home**. Check the manager's owner list or the lease on file first. Type the street address; the city, state, ZIP and country that phones add are dropped, and an address already on file is reused. The paint group is looked up from the paint sheet's address lists; if no list has the address, the desk says so and names the streets the lists cover (unless the pack's `paint.typeNotes` says that kind of home has no paint group). Every link and unlink is written to the audit log with the staff member's email, and unlinking a home nobody else uses removes it.

A person who isn't linked yet sees an **Ask to link my home** button that opens a request with the right title.

Requests sent while signed in are tied to the person (and to their home, if they have exactly one). A request sent before signing in can be added from its private link: the tracking page shows **Add to my home page** to a signed-in visitor, if nobody has added it yet.

## Limits

- Three emails per address in 10 minutes, and 12 in a day. After that the address gets one an hour, so nobody can fill someone's inbox. From the twelfth on, the link in the email lasts an hour, until the next one can go out, so the person can still get in.
- Five wrong codes per email, and 20 per address in a day. After that only the link in the email signs that address in, until the day has passed. A link is far too long to guess, so nobody can lock a person out by typing wrong codes for them.
- `SIGNIN_HOURLY_LIMIT` emails per hour for the whole site (40 if not set), so a script can't spend the email allowance. Anyone can use three quarters of it. The rest is for people who have signed in before, so they still get in on a busy day. The page says the same to both, and counts them the same way.
- A hidden form field turns away simple bots. Turn on [Turnstile](requests.md#spam-guards) before the site is open to everyone.

## Privacy

- The log line for each step holds the step and, for a failed email, Email Service's error code. Never the address.
- Pages for a signed-in person are sent with `cache-control: no-store` and `noindex`. Public pages never read the session cookie; the header's **Your home** link is the same for everyone.
- Names and phone numbers are kept in the records database only, and only staff and the person see them.

## Settings

| Setting | What it does |
| --- | --- |
| `send_email` binding `EMAIL` | Cloudflare Email Service. Required. |
| `EMAIL_FROM` | The sender, such as `signin@your-domain.example`. Its domain must be set up for Email Sending. The community's short name is the sender name. |
| `SIGNIN_HOURLY_LIMIT` | Most sign-in emails per hour for the whole site. Optional. |
| records database `DB` | Required. Migration `0003_signin.sql` adds the tables. |

```jsonc
"send_email": [{ "name": "EMAIL" }],
"vars": { "EMAIL_FROM": "signin@your-domain.example" }
```

### Setting up the sending domain

In the Cloudflare dashboard, open **Compute → Email Service → Email Sending** and onboard the domain. Cloudflare adds the DNS records it needs (SPF, DKIM, a bounce MX and, if there isn't one, DMARC).

On the Workers Free plan, Email Sending delivers only to verified destination addresses, which suits a pilot with a few testers: add each tester under **Email Routing → Destination addresses** and have them click the verification email. Other addresses get the page's "couldn't send" message, and the log shows `E_RECIPIENT_PLAN_RESTRICTED`. Sending to everyone needs the Workers Paid plan ($5 a month, which includes 3,000 emails a month).

## Not yet

- Passkeys. They need a script on the sign-in page, which has none of its own.
- Changing your email. For now, sign in with the new address and ask the manager to move the home link.
- Meeting materials, lease registration and digest settings on the home page.
