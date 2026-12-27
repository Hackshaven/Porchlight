# Shared email for the board

Addresses that belong to an office and not to a person, such as `secretary@example.org`. Email to one goes to whoever holds the office now, in the mailbox they already use, and the association keeps a copy of everything. When a new secretary takes over, an administrator moves the address, and the old email is still there to read.

It's off until a pack turns it on.

## How it works for the person who has an address

- **Reading.** Each email comes to their own mailbox, from "Jane Smith via Secretary". A line at the bottom says which address it came to and links to the whole conversation.
- **Answering.** They press Reply. The answer goes back to the site, which checks that it's really them and that they still have the address. It keeps the answer, then sends it on from `secretary@`. The other person never sees their own address.
- **Writing first.** They send an email to `secretary@` with who it's for on the first line, then a blank line and the message:

  ```text
  To: name@example.org

  Hello, and thank you for your bid.
  ```

  `Cc:` on the next line works too.
- **On the site.** `/desk/mail` has the same conversations, an answer box and **Write an email**.
- **Deleting.** They can delete any copy in their own mailbox. The one on the site stays.

When something can't be sent, it comes back to them with the reason and their own words, and the site keeps it with **Send it again**.

**Reply answers one person.** To add others who were on the email, use the page, which lists them with a box to tick. Reply all in a mail app may write to them straight from the person's own address, outside the site.

**Formatting.** Someone writes in their own mail app as usual. Bold, italics, underlines, big letters, headings, lists, tables, quotes and links go out with the words, and the site shows them too. Fonts and colors are left out, and pictures inside the message go as attached files. What someone writes on the page goes out as plain words.

The site writes the formatting out again from the words, and never passes on an email's own HTML. The formatted words have to be the same ones as in the plain version that every mail app sends with an email, down to a minus or a dollar sign. If they aren't, the plain words go out alone, and the conversation says so. That keeps hidden text, and what a mail app puts under an answer, from going outside. Answers written between the lines of the other person's message often go as plain words for the same reason.

## Who sees what

| Who | What they open |
| --- | --- |
| Someone who holds an address | Its mail, old and new, whatever their role. They answer, mark it done, file it, or mark it as spam |
| Someone whose role opens **Board mail** | The mail of every address. Opening a conversation is written down, once a day for each person. **Change** adds done, file and spam, and still not writing |
| Administrators | All of it, and the only ones who can keep a conversation to administrators |

A conversation can be kept to the board, which closes it to someone who only holds the address, or to administrators. Copies stop going to anyone who can't open it. The Board member role starts with a look at Board mail, unless the board changed that role before the update. Every other role starts closed.

The AI gets none of this mail, and neither do [people's own agents](agents.md).

**Tell people.** Someone who writes to `treasurer@` may think one person reads it. The [privacy page](privacy.md) says who does, if the pack has one that the site writes.

## Giving and taking back an address

**Accounts and roles** (`/desk/accounts`) lists the addresses. Open one to see who has it and who had it before, give it to someone, or take it back. Two people can share one, and one person can have several. The person has to be able to open the staff desk first.

- It counts at once. Someone it was taken from gets no more copies, and an answer they send to an old one comes back to them.
- Taking someone's access away takes their addresses back too.
- When nobody has an address, its mail is still kept. Whoever reads the board's mail gets a note with a link and none of its words, and administrators see a card on their front page.
- People named in the settings (`STAFF_EMAILS`) can have an address like anyone else.

## Turning it on

You need the records database, a private R2 bucket bound as `FILES` ([requests.md](requests.md#photos-and-pdfs)), and email in both directions on the same domain.

1. **Receiving.** Turn on Email Routing for the domain and subaddressing, as in [Forwarding email](minutes.md#forwarding-email), steps 1 and 2. A domain that gets its email somewhere else can't do this without moving it.
2. **Sending.** Set the domain up for [Email Sending](signin.md#setting-up-the-sending-domain). If the `send_email` binding names the senders it allows, add each address.
3. **The pack.** Add this to `community.json`, with the offices you want, and deploy:

   ```json
   "mail": {
     "domain": "example.org",
     "offices": [
       { "id": "secretary", "name": "Secretary" },
       { "id": "treasurer", "name": "Treasurer" }
     ]
   }
   ```

   `id` is what comes before the @. The records use it too, so don't change it later. Set `SITE_URL` as well, or the copies have no links.
4. **Give it to someone** on Accounts and roles.
5. **The address itself.** In Email Routing, add a rule that sends `secretary@example.org` to the Worker. Do this last, so nothing comes in before someone can answer it.
6. **Test it** from an address outside the board: write, answer from your own mail app, and look at the conversation on the site.

**What it costs.** Receiving is free. Cloudflare's free plan sends only to addresses the account has confirmed, which is enough to try it. To answer anyone else, the account needs Workers Paid, $5 a month. The CPU time of a free plan can also be short for a large email.

To stop, take the routing rule away first, then `mail` out of the pack. What was kept stays in the database and the bucket.

## What's kept

The whole message goes into the private bucket, under `mail/` and the month, before anything else happens to it. The database has its words and their formatting, the names of its files, who got copies, and what people did. **Nothing here deletes any of it**, spam included. [Backups](running.md#backups) have the words, and with `--files` the messages.

How long to keep it is for the board to decide, with its attorney: a policy usually names a time for each kind of record and stops for a dispute. The site doesn't do that by itself. Until there's a policy, keep everything.

To make sure that nobody can delete a message by mistake, even in Cloudflare, put a [bucket lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/) on the prefix `mail/`.

Someone who can open the Cloudflare account can read the database and the bucket. Tell the board who that is.

## Limits and safety

| Limit | What happens |
| --- | --- |
| 25 MiB for one email coming in | Cloudflare turns it away |
| 500 emails in a day for the whole site (`IN_A_DAY` in `src/mail-in.ts`) | Senders' mail systems wait and try again |
| 200 emails out in a day from one address, and 20 people on one | It isn't sent, and says so |
| 15 MB of files on a copy | The copy names the rest, and the site has them |

- **Who really wrote it.** An answer is sent on only if it came from the mailbox the copy went to, the sender's mail system vouches for it (DMARC), and that person still has the address. An email from outside that nobody vouches for is kept and passed on with a warning on top.
- **What's in an email is only ever words and simple formatting here.** The page never loads its pictures or runs anything in it, and its files are saved to the device and don't open in the page. Each link says which site it goes to. In spam, and in an email that nobody vouches for, links don't open.
- **Out-of-office messages** from the people who hold an address, and copies that come back, are dropped, so two mail systems can't write to each other all night.
- **An error while keeping a message** makes the sender's mail system try again, so nothing is lost when the site is down for a while. The same message arriving twice is kept once. The site tells by what the message says as well as its Message-ID, because a sender can leave that out or use one twice.
- **A copy that fails** is tried again, up to eight times in three days: first when the sender's mail system brings the email back, and later when other mail comes in or someone opens Mail. Nobody gets a copy twice, and what went to someone outside is never sent again to finish a copy. A copy that can't work until a setting or an address changes isn't tried again, and the conversation on the site says why.
- **Spam.** Nothing more from a conversation marked as spam goes out, copies and answers both. An answer someone sends to it comes back to them. **It isn't spam** opens it again.
- **If the site stops in the middle of sending,** nobody can tell whether the email went. The site doesn't send it again by itself. It asks the person who wrote it to check first.

## Real mailboxes

This isn't a mailbox, so a mail app can't sign in to `secretary@` as an account of its own. Workers can't take the kind of connection mail apps use. If the board wants that, rent mailboxes from a mail host. Then the host gets the domain's mail, and this feature stays off for it.
