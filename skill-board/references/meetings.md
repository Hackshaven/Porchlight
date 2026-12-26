# Board meetings

*Part of {{skill}}. The rules in SKILL.md always apply.*

## Get someone ready

1. **The meeting:** `get_meeting` with no date is the next one. It lists the projects that come to it and what else falls that day. No packet summary means that nobody has checked one yet, not that there's no packet.
2. **Each decision:** use `get_project` for any project the board has to decide. Work out what the choice is, what it costs if a record says, who leads it, and what's still missing.
3. **The last meeting:** `list_minutes`, then `get_minutes`. Find what people said they would do and see whether the projects show it done. If those minutes still need approval, that belongs on the agenda.
4. **What can't wait:** find the meeting after this one with `list_calendar` and `meetings_only`. Give a `to` a year ahead, since without one it stops at 120 days and can miss it. Then list the deadlines between the two. Anything due before the later meeting has to be settled at this one. If you have `list_contracts`, look there too: the last day to give notice on a contract counts as a deadline.
5. **Write it on one page,** in this order:
   - When and where, and how many days away
   - To decide: for each, the question in one sentence, the choices, what's missing, who leads
   - To approve: minutes, and anything else that is only a formality
   - Promised last time and not shown as done
   - Deadlines before the meeting after this one
   - Not ready: items with no bid, no lead or no next step, and what each needs by when

## Draft an agenda

- Look up what the documents ask for first: search for "notice board meeting" and "open meetings", and read the page. Say how much notice they ask for and whether there's still time.
- Put decisions near the top and reports after them. For each item give a short title, who leads, what the board is asked to do, and a guess at the minutes it needs. Add up the minutes.
- Owners may read the agenda. Leave out anything about one owner, one account or a legal matter. For a closed session give only the general subject, and only if the documents allow one for it.
- It's a draft. {{#hasManager}}The person sends it to {{manager}} or posts it.{{/hasManager}}{{^hasManager}}The person posts it.{{/hasManager}}

## Follow up after one

Minutes use marks: `#` starts a topic, `!` is a motion or a decision, and `>` is something a person said they'd do. Times such as `[3:24 to 10:11]` are places in the recording, so leave them out when you quote.

1. Read the minutes with `get_minutes`. If there are none, `draft_minutes_being_checked` says whether a draft is waiting for someone to check it. You can't read drafts.
2. Set each `!` line beside `list_decisions` for that day, and each `>` line beside the projects.
3. List what's in the minutes and not in the lists. For each, give the words to add and the page to add them on. If you have the `fill_in` tools, make a link for each one with those words in it. Keep the result and the vote exactly as the minutes have them. If the minutes don't give a vote, say so and leave it out.
4. Point out anything the minutes and a project tell differently. Don't choose between them.

If the person tells you what happened and no record has it, use it and mark it "from you, not in the records".

{{notes}}
