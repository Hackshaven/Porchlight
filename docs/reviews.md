# Architectural reviews

A place for the people who review requests to change the outside of a home: is the application complete, what do the rules say, what was decided before, what do the others think, what was decided, and the letter that tells the owner.

**People decide.** The screen keeps the rules, the deadline and the record in front of the reviewers. It never approves or denies a request, never counts views as votes, and tells the owner nothing until someone presses a button.

## Turning it on

Add a `reviews.json` to the pack. Without it, `/desk/reviews` isn't there, and a request's page keeps its "Application is complete" button. The deadline comes from `community.clocks.architecturalDecisionDays`.

Everyone on `STAFF_EMAILS` can work on reviews, and so can anyone whose [role](accounts.md) opens them, such as a review committee that sees nothing else. A [requests-only sign-in](requests.md#requests-only-sign-ins) can't open them. It keeps the "Application is complete" button on the request's page, and it reads the letter there, like every other reply. Reviews aren't shared with [people's own AI agents](agents.md).

## The list

`/desk/reviews` shows open architectural requests with the next step for each one, soonest deadline first. Before the clock starts it shows the earliest day a decision could be due, counted from the day the request came in, so a slow first look doesn't surprise anyone. Below them are approved changes whose work isn't finished yet, which stay on the list after the request is closed.

## One review

1. **Is it complete?** One line for each thing an application needs, with the owner's own answer beside it. Mark what's missing and the page drafts a message that asks for it. Someone reads it and sends it, and the request says "Waiting on you". When nothing is missing, someone gives the day the last piece came in, and the decision clock runs from that day, not from the day someone looked. While a line is marked missing the clock can't start, from here or from the request's own page.
2. **What the rules say.** The rules for this kind of change and this kind of home, each with a link to where it's written, and what state and federal law keeps an association from refusing. Anyone reviewing can mark a line and leave a note. Two people can work at once: saving changes only the lines you changed.
3. **Earlier decisions.** What was decided at this home and on the same kind of change, with the conditions and reasons.
4. **What reviewers think.** A note from each reviewer to the others, or that they're stepping aside. Views aren't votes. How a decision is made, at a meeting or in writing, comes from the governing documents, and `voting` in `reviews.json` is the place to say it.
5. **The decision.** Someone records what was decided, the day, how and the vote. A denial needs its reasons, and an approval with conditions needs the conditions. It can be changed until the letter goes out.
6. **The letter.** Drafted from the recorded decision and nothing else, for someone to read, change and send. It can't be sent while it still has a `[fill in: …]` or a mark like `[address removed]` in it. Sending puts it on the owner's request page, marks the request "Decision made", stops the clock and emails the owner when emails are on. The page says whether the email went out, and has a version to print and mail. Changing the decision throws the draft away and writes a new one, so an old letter can't go out with a new decision.

After the letter goes out, the review can only be read. **Take this up again** keeps the old decision on the record as replaced, with the reason, and opens the review for a new one. For an approval, someone can mark the day the work was finished.

A request's status, its replies and its files stay on the request's own page, `/desk/r/<number>`.

## Past decisions

`/desk/reviews/decisions` lists every decision whose letter went out, with search, a filter by kind of change and a spreadsheet to download. **Add an earlier decision** brings in one from old letters or minutes: only the outcome, the change and the day are required, since old papers often leave out the rest. Leave out owners' names. The address is enough.

## An AI's first read

When the site has Workers AI, a reviewer can ask for a first read: what looks missing, which rules apply and what to ask, with a citation for each point. It runs only when someone presses the button, and it's labeled as an AI's. It never gets a request [only the board](requests.md#only-the-board) sees.

- It reads the document pages that the checklist lines link to and the law's limits, for this change and for every decision. When no line links to a page of the library, it searches the documents.
- It gets the owner's answers, and what they wrote later, without names, addresses, phone numbers, emails or signatures. When the owner writes again after a read, the page says so. It can't see photos or files.
- It's told never to bring up a disability the request doesn't mention, or to suggest asking about one.
- It's told not to say how to decide, and a sentence that does so anyway is taken out before anyone sees it.
- The latest one is kept with the review, for staff only. Logs hold counts, never words.

It uses `AI_MODEL`, the same as [Ask](ask.md), and never the paid model a board can choose for its drafts.

## reviews.json

```json
{
  "reviewer": "the Architectural Committee",
  "note": "The committee has 45 days to decide ([Declaration 3.2](/library/declaration/3)).",
  "voting": "The committee decides at a meeting, or by email when all three members vote yes.",
  "complete": [
    { "id": "colors", "label": "The name and code of every color", "for": ["Paint"], "field": "paint-colors" }
  ],
  "rules": [
    { "id": "fence-height", "label": "The fence is no taller than five feet", "for": ["Fence or gate"], "field": "fence-height", "source": { "label": "Declaration 3.3", "href": "/library/declaration/3" } }
  ],
  "law": { "energy-devices": ["Solar panels"] },
  "letter": { "approved": "This approval isn't a building permit.", "denied": "You can ask the Board to look at this decision." }
}
```

- `reviewer` (required): who decides, as the letter names them. Start it with a small letter if it's a phrase, such as "the Board".
- `note`: shown beside every review, such as the deadline and where it's written. Links are allowed here, in `voting` and in the lines.
- `voting`: how a decision is made. Shown next to the reviewers' views.
- `complete` and `rules` (required): the two checklists. Each line has:
  - `id`: lower case letters, digits and dashes, used once. Answers are saved under it, so don't use an old id for a new rule.
  - `label`: one thing to check, written so that "yes" means it's fine. A missing piece's label goes into the message to the owner.
  - `hint`: more detail, for reviewers.
  - `for`: the kinds of change it's about. They must be answers to the `subject` question of the pack's architectural [form](forms.md). Without it, the line is on every review.
  - `homes`: the kinds of home it's about, from `community.homeTypes`. Lines for one kind stay while the kind of home isn't known.
  - `source`: where the rule is written. A link to a page of the [document library](library.md) also gives that page to the AI.
  - `field`: a question on the form. The question and its answer show under the line.
- `law`: which kinds of change each topic of the law pack's `limits.json` is about. Limits under the topic `any` show on every review.
- `letter`: words added near the end of every approval or denial, such as permits or how to appeal.

A request that didn't come in on the form has no kind of change yet. The reviewers pick it at the top of the page, and can correct one there too.

## Records

Checks, views, decisions and letters live only in the database (`migrations/0024_reviews.sql`), never in the pack. Every save goes in the audit log with the person's email. What reviewers write can be part of the association's records, and an owner may have a right to see it, so the page asks them to write it that way.
