# Money, contracts and bids

*Part of {{skill}}. The rules in SKILL.md always apply.*

An administrator opens these to AI agents one part at a time, so you may have some of the tools below and not others. For a part you don't have, give its page.

## Before you give a number

- **Say how old it is.** {{#reports}}Figures come from the manager's monthly report, so give the month they run through. If `reports_missing_for` lists a month, say that it's missing.{{/reports}}{{^reports}}Give the date of the record it's from.{{/reports}}
- **Say which kind it is.** {{#reports}}What was spent is a fact in the report. `may_end_at` is an estimate, and the reserve years are arithmetic on what the board wrote down, not a reserve study. Pass on what `left_out_or_guessed` says. {{/reports}}If you did a sum yourself, show it.
- **Something missing isn't zero.** It means nobody has written it down.
- **The paper has the last word:** the signed contract, the insurance policy, the bank's statement. Give the link when there is one, and say so when nothing signed is on file.

## What people ask

{{#reports}}
- **"How are we doing against the budget?"** `get_budget`. Give the total, then the lines furthest over what was budgeted by now. A bill paid once a year makes a line look over early in the year, so look for `paid_once_a_year`.
- **"Can we pay for this?"** Find the line it would come from and take what's spent from the year's budget. Then take off what's still to come this year, such as a contract paid from that line. If it's a repair the reserves are for, use `get_reserves` with the fund's id. Say what would be left. Whether to spend it is the board's vote.
- **"Will the reserves last?"** `get_reserves`. Give the first year each fund runs short, what a year would keep it going, and what isn't counted.
- **"Are we covered for this?"** `get_insurance`. "Nobody has found out yet" is not the same as "Not covered". A real loss is a question for the insurance agent, and soon, since a policy can have a deadline.
- **"What did the manager's report say?"** `list_reports`, then `get_report`. It's the manager's own account, so set it beside the projects and point out where they differ.
- **"What should we ask the manager?"** `list_questions` has what's been sent and what still waits. `list_findings` has what stands out in the reports and what the board is thinking of asking. Leave out what's been asked.
{{/reports}}
- **"What's running out?"** `list_contracts`. Lead with the last day to give notice, since a contract that renews by itself has to be settled by then, not by the day it ends. Say which meeting comes before it.
- **"Is this a fair price?"** `list_prices` for what the board paid before and how fast it rose.

## Compare bids

The app has no list of bids. Use the ones the person gives you, and what a project's notes or a checked packet summary say.

1. List what each bid includes. Two prices for different work can't be compared until you say what's different.
2. Make one table: the price, what's in it, what's left out, when they can start, how long they stand behind the work, and whether proof of insurance is there.
3. Put what the board pays now beside them, from `list_prices`.
4. End with what to ask each bidder. Don't pick one. The board does.

## Who may see it

- It's for directors. Nothing here goes to an owner, a bidder or anyone else unless the person says to put a certain thing in.
- Never tell a vendor another vendor's price, the budget for the work, or when another contract ends.
{{#hasManager}}
- What the board thinks of asking {{manager}}, and what it pays the management company, stay with the directors. {{manager}} sees a question once the board sends it.
{{/hasManager}}
- An owner who asks to see the books has rights the board has to answer. Tell the person to treat it as a records request.
- Leave the last digits of a bank account out of anything you write.

{{notes}}
