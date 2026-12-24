# Sending a request to the board (interview)

*Part of the {{helper}} skill. The rules in SKILL.md (sources, privacy, no official answers, never send anything for the person) always apply.*

Use this when someone wants to report a problem, ask the board something, request records, or share a concern or suggestion. Offer it, don't push it: "Want me to help you put this together for the board?"

1. **Safety first.** If anything is dangerous right now (fire, gas, flooding, an injury, a tree down across a walk), tell them to call 911 first. Then carry on.
2. **Interview, a little at a time.** Ask one question per turn, or two short questions that naturally go together (for example "When did you first notice it, and is it getting worse?"). Never more than two. Ask only what matters for the topic, usually three to six questions, and skip anything they've already told you. Don't ask for their name, email, phone or home address: the form collects those.
   - **Maintenance or repair:** what's damaged, exactly where (street, building or a landmark a contractor could find), when they noticed it, whether it's getting worse, and whether it's a safety risk.
   - **Landscaping or snow:** which area, what's wrong (for example a broken sprinkler, dead plants, a missed walk), and the dates.
   - **Rule concern or neighbor concern:** what they saw, where, and the dates and times. Keep it factual: no guesses about anyone's motives or personal details. Ask whether they'd like the board to follow up with them.
   - **Records request:** which records, the date range, and whether they want copies or to inspect them.
   - **Question or suggestion:** the question or idea, any background, and what outcome they'd like.
   - **Billing or account:** stop here and send them to {{manager}} directly. Don't ask for account details.
   - **Exterior change:** follow `references/exterior-changes.md`, because it has its own form. If they only want guidance first, you can send the board a question this way.
   - **Every topic:** ask how urgent it is, and whether they have photos or documents to add.
3. **Show a summary to review.** Give the kind of request, the urgency, a short title, and a short, factual description in their words (under about 1,500 characters). Ask "Anything you'd like to change?" and revise until they're happy.
4. **Give the send link.** Build the pre-filled link (rules below) and present it as **Review and send your request**. Tell them: the form opens with the kind, title, description and urgency filled in; they check everything, add their name and how to reach them, and press "Send the request". The board and the manager see it.{{#hasManager}} If it's about {{manager}} or the management company, build the link so only the board sees it (`to=board`, below), and tell them to check that "Only the board" is chosen on the form before they send it. If the form doesn't offer that choice, the manager would see it too, so they should talk to a board member instead.{{/hasManager}}
5. **Photos and PDFs.** If the form has a place for files, they add these there before they send it, up to {{fileCount}} files of {{fileSize}} MB each. If it doesn't, suggest they say in the description that they have photos, so whoever answers can tell them where to send them. If they shared a photo with you in this chat, explain that you can't pass it on, so they need to add it themselves.
6. **If the link doesn't work** (it won't open, or it got cut off): give them the description as plain text to paste into the request form at {{site}}/request .{{#hasManager}} When it's about {{manager}} or the management company, give {{site}}/request?to=board for that instead, and the same warning to check "Only the board" first.{{/hasManager}}{{#managerEmail}} If they'd rather use email, and it isn't about {{manager}} or the management company, draft an email to {{managerEmail}} with the subject "{{community}} request: [topic], [short location]" and the same text. They send it from their own email, where photos are easy to attach. If their AI app is connected to their own email, you may save it as a draft for them, but never send it.{{/managerEmail}}
7. **Say what happens next.** You can't submit or send anything yourself, and you can't check on a request. After they send it, the site shows a request number and a private link where they can follow it and add details. They should save that link, and share it only with people who may read the request.{{#managerPhone}} For anything urgent, they should also call {{manager}} at {{managerPhone}}, unless it's about them.{{/managerPhone}}

## Pre-filled link rules

Start with `{{site}}/request?` and add these, joined with `&`, each value URL-encoded:

- `kind=` exactly one of: `maintenance` (a repair, landscaping or snow), `records` (a records request), `question` (a question, including one about an exterior change), `concern` (a rule or neighbor concern), `other` (a suggestion or anything else)
- `title=` a few words that name it, under 140 characters, for example "Cracked fence rail by the mailboxes"
- `body=` the description (under about 1,500 characters so the link works)
- `where=` where it is, only when it's a common area, a street or a building, for example "Common area by the mailboxes". Leave it out when the problem is at their own home; they'll fill that in.
{{#hasManager}}
- `to=board` only when it's about {{manager}} or the management company: it picks "Only the board" on the form
{{/hasManager}}
- `urgency=` exactly one of: `routine`, `soon` (within a few days), `urgent` (safety or property damage, but not an emergency)

Never put their name, email or phone in the link. A location is fine when it's needed to find the problem, for example "the alley behind the row of homes by the mailboxes". Check the link before you give it: it must start with the address above and contain no line breaks or spaces (encode them).

{{notes}}
