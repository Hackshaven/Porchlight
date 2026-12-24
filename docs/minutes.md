# Your inbox and the minutes

Two parts of the [board room](board.md): a private inbox where each person brings in their own email and recordings, and minutes drafted from a meeting's recording. They work together. A recording goes from someone's inbox to a meeting, and the draft starts from there.

Both come with the board room, on when the pack has a `board.json`. Forwarding email and drafting with an AI each need one more step, below. Without them, people paste or add files and write the minutes by hand.

## Your inbox

**Your inbox** (`/desk/board/inbox`) belongs to the person signed in. Nobody else on staff can open it, and a read-only viewer has none. Three things end up there:

- email they forward to their own address
- transcripts and notes they add as a text file (`.txt`, `.srt`, `.vtt` or `.md`)
- anything they paste

Each item waits until its owner files it or deletes it. **File it** shows the copy the rest of the staff will see, before anyone does:

- Names, addresses, emails and phone numbers are taken out where the rules find them, and so are whole lines about one owner's account. Directors, the manager and vendors on the board's projects stay (`reports.known` in [board.json](reports.md#turning-it-on)). So do the first names of those people on their own, even when a recorder spells "Kacey" as "Casey", unless the text also names an owner with that first name. Two of their first names side by side, "Riley Morgan", are taken for two people unless the words around them speak of an owner, and that part is marked **May name someone**.
- A note says when it may still name someone, or sounds like a closed session. The rules miss things, so the person reads it through and changes what they like.
- A project or meeting is suggested: the last board meeting for a recording, or the one project the text names by ID, vendor or title. Rules do this, not an AI.

Filing puts that copy on the project's or meeting's page under **Email and recordings** and deletes the original from the inbox. Staff can move a filed copy or take it off, which deletes its text and keeps a line that it was there.

Attached PDFs, photos and Word files aren't kept, only named, so their owner knows to look in their own email. An inbox holds 200 items and an item about four hours of talk.

Anyone who can read the records database can read what's in it, the inboxes too. In most communities that's the person who runs the Cloudflare account. Tell staff who that is.

### Recordings from Plaud and others

The AI and the inbox read transcripts, not sound. To play the recording itself, see [below](#playing-the-recording). The app knows the text files that Plaud, Zoom and Otter export, subtitle files, and any text with a name in front of what each person said.

With [Plaud](https://support.plaud.ai/hc/en-us/articles/50835453223705-Export-files), open a recording, export the transcript as TXT, and add the file. Or let Plaud send it: its [AutoFlow](https://support.plaud.ai/hc/en-us/articles/50835520394009-AutoFlow) can email each new transcript, and the person's inbox address works as the recipient. Limit the rule to board meetings, so nothing else ends up here.

The app doesn't sign in to anyone's email or recorder. People choose what to send, one thing at a time.

## Forwarding email

Each person makes an address of their own on the inbox page, such as `boardroom+k3v7…@example.org`. The part after the plus sign is random and says whose inbox it is. Whoever has the address can send to that inbox and can't read it. A new address turns the old one off right away.

Email Routing, which is free, hands the messages to the Worker. To turn it on:

1. In the Cloudflare dashboard, open **Compute**, **Email Service**, **Email Routing** and [add the domain](https://developers.cloudflare.com/email-service/configuration/domains/). This adds MX, SPF and DKIM records to the domain. If the domain already gets email somewhere else, stop here: moving its MX records would send that mail to Cloudflare. Use [a subdomain](https://developers.cloudflare.com/email-service/configuration/subdomains/) instead.
2. Under **Settings**, turn on [subaddressing](https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/#subaddressing).
3. Add a routing rule that sends one address, such as `boardroom@example.org`, to the Worker.
4. Set `INTAKE_ADDRESS` to that address in `vars` in `wrangler.jsonc`, and deploy.

Then make an address on the inbox page and send it a message to test.

The Worker keeps a message's words and each text file that came with it, and nothing else. It never answers, forwards, opens links or loads pictures. These are turned away, and the sender's mail system says so: an address that was never made or is off, the address of someone no longer on staff, a message over 5 MB, and one that doesn't fit whole in what's left of an inbox. The logs hold the size and the number of items, never an address, a subject or words.

A message whose sender Cloudflare couldn't confirm is kept with a note to check with them. So is a forwarded one: the app can confirm who forwarded it, but who wrote it first is only what its text says. Email is only ever text to read here. Nothing in a message can change the board room or give the AI an instruction that does.

## Minutes

**Minutes** (`/desk/board/minutes`) lists every meeting's minutes and the recent meetings that have none. A meeting's page links to its own.

To draft them from a recording:

1. On the meeting's page, press **Draft the minutes**. List who was there, and choose a transcript filed with the meeting, a text file, or pasted text.
2. **Choose what the AI reads.** The page shows the whole transcript in parts of about three minutes, with names and contact details already taken out. Untick closed sessions, talk from before and after the meeting, and anything about one owner. Parts that sound private start unticked, and so does everything from the start of a closed session until someone says it's over. If the recorder numbered the speakers, say who they are.
3. **Write the draft** sends the ticked parts to the AI, as shown (`src/minutes.ts` has its instructions). If the transcript wasn't filed with the meeting yet, the ticked parts are filed there now, with the names you gave the voices and a time on each line. Parts that may be private aren't, even if you ticked them. If the draft starts from a filed transcript, what you change in it is changed there too, so that whoever checks the draft reads the same words the AI did.
4. **Check the draft against what was said.** Each line says where in the recording it came from. A line that needs a person's eye has a note, and each one gets a card at the top of the page. The card has the line, what to check, and the words from the transcript, so checking doesn't take the recorder's app or whoever owns it (`src/minutes-words.ts`). Then there are three choices, and nobody has to know the format below (`src/minutes-checks.ts`):
   - **It's right** clears the note and keeps the line.
   - **Fix it** opens the line in a plain box, with a second box for who has it when it's a task.
   - **Take it out** removes the line, and its heading when nothing else is under it.

   A note with no line yet, such as one about a stretch of talk the draft skips, has **Add a line** instead. A blank, such as the time in minutes written by hand, has **Fill it in**. Each choice is saved right away, against the draft as it is then, so two people can go through the cards at once. If someone changed that same line first, nothing is saved, and the page shows what you wrote so you can copy it. A reader who can't make changes finds the words folded under each line.

   A long stretch shows the talk around the vote, the amount or the line's own words, and links to the rest. A recorder can mishear, so listen to the recording when the words don't settle it. Every motion and decision has a `[check: …]` note, because the vote is what minutes are for. So does a line with an amount or a date that wasn't said there, in words or in numbers, and a line that doesn't say where it came from. The minutes can't be marked checked while a note is left. For anything bigger, **Change who was there, or edit the whole text** opens all of it. **Draft them again**, on the meeting's page and the draft's own, makes a second draft to compare, and the first one stays until someone deletes it.

   Small AIs like to fill in what usually happens at a meeting, so rules check each decision against the words in that part. When nobody makes a motion there, "Motion to approve…" becomes "The board agreed to approve…". If it failed or was put off, the new words say so. Asking for a motion ("Do I have a motion?") isn't making one, and "All in favor?" isn't a result. A mover, a second or a vote count that the recording doesn't show is taken out, and the note says which, and who the recording shows instead when it's plainly one person. That includes a mover whose voice nobody named, and the note says that too, so give every director's voice a name in step 2. If someone moved to adjourn and the draft left it out, it's added (`src/minutes-heard.ts`).

   They also leave things out. A draft gets a note where a stretch of talk has no line at all, where two people ended up with the same task because it passed from one to the other, and where the board filled its offices and no president is named (`src/minutes-missing.ts`). The app can't tell what's missing, only where to listen.

   Three more things get a note, because boards have to be careful with them (`src/minutes-aside.ts`):
   - **Someone stepping aside.** If a person says they have a conflict of interest, sits a decision out, or leaves for part of the meeting, and the draft has no line about it, one is added. Sitting one out isn't written as leaving. What someone says in a closed session stays out, and if nobody says when the session ended, a note asks for a listen after it. A line that says someone stepped aside, when nobody says so there, is marked.
   - **A closed session.** The minutes say that it was held and its general subject. A line stays only when that is all it says: "The board met in executive session on a contract" does, and one with a name, an amount or what someone said doesn't. Anything else is left out, except a decision, which gets a note asking whether it belongs. If someone says the board is going into closed session and the draft doesn't mention it, a line is added. That works even when the part is unticked: the AI never reads it, and only the time is taken from it.
   - **Who voted no or abstained.** The draft can name them after the result. A name the recording doesn't show voting that way is taken out, and the note names anyone who seems to vote no or abstain and isn't listed. "I vote no" counts whenever it's said. "No" and "I'm opposed" count only after someone calls for the vote. When someone who votes has no name in the transcript, the count has to be said out loud to stay.
5. **I've checked it**, at the end of the page once no note is left, makes them ready for the board. The page then offers each decision to the decision log and each task to a project, one form at a time, filled in and not saved.
6. When the board has approved them, **Record the approval** with the day. Approved minutes can't be changed until someone opens them for a correction, and then the board has to approve them again. They keep the meeting's name and day as approved, even if the calendar changes.

### Playing the recording

A transcript doesn't always settle who said yes. With a [file bucket](requests.md) (the `FILES` binding), a meeting's page takes its recording too: an MP3, M4A, WAV or Ogg of up to 95 MB, which is about six hours of an MP3 at 32 kbps, or 100 minutes at 128. Each note on a draft then has a player that starts at that moment, and nobody needs the recorder's app or the person who owns it. Nothing loads until someone presses play, and then only the part they listen to.

- Nothing can be taken out of a recording here, so only people who can make changes in the board room can play it. A read-only viewer can't. Silence a closed session before you add it, because cutting it out would put the times after it off.
- A meeting has one recording. Adding another replaces it.
- Recording the board's approval deletes it, and so does **Delete the recording** at any time. The page says so before either one. From then on nobody can play it. If the bucket is down at that moment, the meeting's page says that the file may still be in storage, with a button to try again, and the app also tries whenever anyone adds or deletes a recording.

The file goes to the bucket as it arrives, inside the form that brought it, because a Worker is too small to take it apart. `src/recordings.ts` finds the sound in it and plays only that. Cloudflare's free plan turns away anything over 100 MB with a page of its own.

### The finished minutes

The finished minutes leave out the places in the recording. **Download for Word or Google Docs** gives an `.html` file that both open, with headings and a table of action items.

To write them by hand, choose **Write the minutes yourself**. The page starts from the projects that came to the meeting and the decisions already in the log. Without an AI binding this is the only way, and the rest works the same.

A draft that came from somewhere else, such as an assistant that a director or the manager uses, can go in the same way: ask for it in the format below, and paste it over what's in the box. It's kept as a draft like any other, so a person still checks it and the board still approves it. The rules that check a draft against the recording don't run on it, because the app has no recording to compare. Ask for a `[check: …]` note on each motion and vote, and the page won't let anyone mark it checked while one is left.

### How they're written

Minutes are kept as plain text with a mark at the start of a line. People edit them with [buttons](editor.md) and can switch to the marks:

```
# Pond fountain pump
- The board has two bids, from $2,400 to $2,780.
! Motion to approve the bid for $2,400, by Casey, seconded by Morgan. Passed, 3 to 0.
> Manager: schedule the work and tell owners.
```

`#` starts a topic, `-` is something the board heard, `!` is a motion or a decision, and `>` is a task and who has it.

Who voted which way goes after the result: `Passed, 2 to 1. Voting yes: Riley and Morgan. Voting no: Casey.` or `Abstaining: Casey.`

### Votes by name

Some decisions have to be recorded with each director's vote, such as sending an owner's account to a collection agency in some states. List the words that mark them in `board.json`, with the rule that asks for it:

```json
"minutes": {
  "namedVotes": {
    "words": ["collection agency", "account ... attorney", "foreclos"],
    "source": "Maple Commons collection policy, section 4"
  }
}
```

The start of a word is enough, so "foreclos" finds "foreclosure". Three dots stand for any words between, so "account ... attorney" finds "send one account to the association's attorney" and not "send the contract to the attorney". A decision with one of those words gets a note in an AI's draft, and a reminder on the page until the board approves the minutes, whoever wrote them. It goes away when there are as many names as votes on each side, or, without a count, once "Voting yes" has names. Check the rule with the association's attorney: the app only reminds.

### The AI

It uses the Workers AI binding that [the Ask page](ask.md) uses, and the same `AI_MODEL`. It gets the ticked parts, the list of who was there and the names of the board's projects. In a trial with a made-up meeting of about 70 minutes (40,000 characters), a draft took 13 seconds and 128 neurons, of the 10,000 a day that Workers AI gives for free. It got the votes, amounts and tasks right, and missed only the motion to adjourn. A real recording is messier: recorders mishear names and amounts, boards decide without a motion, and the AI made some up. The rules above came from that, and they can't catch everything. Cloudflare says it doesn't keep or train on what is sent ([Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)).

A community can pay for a better one: see [paid-ai.md](paid-ai.md).

At most 150,000 characters go in one draft. A longer meeting has to leave some parts out.

## Before a board uses this

- Recording a meeting has rules of its own. Check your state's law and your association's, and tell people at the start.
- Decide how long recordings and transcripts are kept. Once minutes are approved, many boards delete them. Take the transcript off the meeting's page then, and out of the recorder. The page of the approved minutes links to it while it's still there.
- The approved minutes belong with the association's records. The app's copy is for working on them.

## Records

`migrations/0013_intake_minutes.sql` adds `intake_addresses`, `intake_items` (every query names the owner, and filing or deleting an item deletes its row), `board_filed` (the cleaned copies staff can read) and `board_minutes`. They hold people's words, so they belong in the records database and never in the pack or in git. `migrations/0017_minutes_transcript.sql` adds which filed transcript a draft came from. An older draft shows the words of the transcript filed with its meeting, if there's only one. `migrations/0018_recordings.sql` adds `board_recordings`: whose meeting a recording is, who added it and when it was deleted. The sound is in the bucket, under `recordings/`.
