# Monthly reports and meeting packets

Managers send boards two kinds of paper: a report every month (the figures, and often a written report on what was done) and a packet before each meeting. This part of the board room reads them, says what changed, and helps the board ask about it. It's a prototype, like the rest of [the board room](board.md).

Three rules hold everywhere:

- **Report files stay where they are.** A report's PDF is read in the browser of the person adding it. Pages that list owners, their balances or bank papers are dropped there and never sent. The app keeps figures and wording, plus a link to the original.
- **Plain rules read the numbers.** No AI sees a balance sheet or a budget, and nothing added under Reports goes to one. An AI only drafts packet summaries, from pages a person has looked at and ticked. When a packet includes the manager's monthly report, those pages start unticked.
- **People decide.** Nothing is sent to the manager from here. A question is only a suggestion until someone keeps it, and an AI's draft stays off the meeting's page until someone has checked it.

## Adding a report

**Reports** (`/desk/board/reports`), **Add a report**. Choose the financial report or the management report, then its PDF. The page says how many pages it kept and how many it left out. The next page shows what was read, before anything is saved.

- **Financial report**: only the balance sheet and the budget comparison are kept, whatever else is in the file. The lines are checked against the report's own totals, and the preview says when they don't agree, which usually means a line or a page wasn't read.
- **Management report**: the lettered items under each numbered heading, the list of contracts, and any totals given in words. Names that look like owners', home addresses, emails and phone numbers are replaced with `[name removed]` and the like. An item about one owner's account is left out whole. Every item is in a box, so whoever adds the report can fix the wording or empty a box to leave it out. Rules like these can miss a name, so look before saving.

A scan has no text to read. Run it through a scanner app that recognizes text first, or paste the text in the box.

A second report for the same month is a revised version: the last one counts, the first is kept, and the report's page lists what changed in any column. A report can be taken off the list. Its row stays, marked removed.

### What the rules expect

- A page headed `Balance Sheet`, with account lines such as `1000 - Operating Checking   $18,240.00` and a `Total …` line closing each group. Cash and reserves are told apart by the group's name, such as "Cash - Reserves".
- A page headed `Budget Comparison`, `Budget vs Actual` or `Income Statement`, with the dates it covers and seven amounts on each line: actual, budget and variance for the month, the same three for the year to date, and the year's budget.
- A management report with a date near the top, headings numbered `I.`, `II.`, `III.`, and items lettered `A.`, `B.`, `C.` The heading's words say what kind of items they are: completed, in process, for board review. A contracts table has a heading row with "Type", "Vendor" or "Company", and "Expires" or "Ends".

Other layouts may read partly or not at all. The page says so and saves nothing. The rules are in `src/financials.ts` and `src/management.ts`.

## What it notices

The Reports page groups what stands out into things worth asking about and things that are just good to know:

- a month whose report hasn't come by the day it's expected
- a CD about to mature, or past its date with nothing said since
- money one fund owes another that hasn't moved in months
- a large account that left the balance sheet, and where about as much turned up
- more than the insured limit in one account
- a monthly charge that went up or down and has stayed there for two months or more
- spending with no budget, a line past its whole year's budget, budget entries with the wrong sign, a budget that changed during the year, and figures of earlier months that were changed later
- work that has been "in process" in three reports or more, work that was in process and is no longer mentioned, and items listed as finished whose own words say something is still open
- contracts near or past their end date
- totals in the management report that don't match the financial report
- a meeting notice whose weekday and date don't agree

Each says what the reports show, not why. The deposit insurance limit is the FDIC's $250,000 for each owner, bank and kind of account ([fdic.gov](https://www.fdic.gov/resources/deposit-insurance/understanding-deposit-insurance)). A bank can spread money over several banks to cover more, so the app asks rather than warns.

**Money by month** (`/desk/board/reports/money`) charts reserves, operating cash and spending against budget, with the same figures in tables. The [money pages](money.md) use the latest report's figures for the budget, the reserve funds and the bank accounts. When a month's report is missing, its spending is worked out from the year-to-date columns around it and drawn lighter.

A management report's page also matches its items to the board's projects by the words they share. "Add to G-1" opens that project with the report's wording added to its next step. Nothing changes until someone saves it. Open projects the report doesn't seem to mention are listed too.

## Questions for the manager

**Questions** (`/desk/board/reports/questions`) drafts a question for each thing worth asking about. One person, such as the treasurer, goes through them: change the wording, untick the ones not to ask, save. The kept ones become a numbered list to copy into an email. The app doesn't send it. After sending, tick the ones that went out and press "I sent these". They move to the ones waiting for an answer, where the answer can be written down, and a manager who signs in sees them. The rest stay on the list for another time.

A community that charges a fee when a home sells can have those checked too, against the county's record of sales ([property.md](property.md#recorded-sales)).

Each question is suggested once. When next month's report shows the same thing, it isn't suggested again. When the figures or dates change, that is a new question.

### The manager's side

A manager who signs in with a role that can change **The manager's reports** sees the questions the board has sent at the top of the staff desk's front page, the longest wait first, above everything else that waits. **Answer** opens `/desk/board/reports/asked`, where they write a reply, add files, or both. "Send, with more to come" keeps the question on their page.

- **They see what was sent, and nothing before that.** Suggestions, questions that are ready but not sent, and ones the board left out aren't on their page. Neither is what the board wrote down as the answer, nor a file the board added. **See what the manager sees**, on the board's list, opens their page to look at. Only someone whose role opens neither the board room nor the contracts can answer there.
- **The board says when a question is settled.** A reply shows on the board's front page and at the top of its list, with "That settles it" and "We still need more". The second puts the question back on the manager's page, with what they wrote still in the box. Until it's settled, the manager can change the answer or take away a file they sent.
- **Email still works.** When the answer comes by email, someone on the board writes it down as below, and the question leaves the manager's page.

Nobody gets an email from this: the board sends its questions itself, and looks at the front page for the answers.

### Writing an answer down

An answer can be words, files or both, such as a signed contract the board asked for. "Save, still waiting for more" keeps the question on the waiting list when only part has come. A saved answer can be changed later, and more files added.

Files need the R2 bucket that [requests](requests.md#photos-and-pdfs) use, bound as `FILES`. Without it, answers take words only. The same checks apply: photos lose their camera details, and PDFs with scripts, attachments or a password are refused. Up to 6 files and 30 MB at a time, 10 MB a file, 12 files a question. They don't count toward `UPLOAD_DAILY_LIMIT`, which is there for forms anyone can send. A file keeps its own name, so two contracts can be told apart. Only staff can open one, PDFs only download, and removing one deletes the stored copy and leaves a line in the audit log. The app's copy is for convenience: keep the original with the association's records.

## A packet on one page

On a meeting's page, **Summarize the packet**:

1. Choose the packet's PDF files. They are read in the browser, and pages about owners are dropped there.
2. Look at the pages. Names, addresses and contact details have been taken out where the rules found them, in the files' names too, and a badge marks pages that may still name someone. Pages of the manager's monthly report have a badge and start unticked. Untick a page or change its text. Balance sheets and budgets are set aside, because the AI doesn't read those.
3. **Write the draft** sends the ticked pages to the AI (`src/packets.ts` has its instructions). It lists what the board has to decide, then a few topics, and names the page each line came from.
4. Check the draft against the packet, in [an editor with buttons](editor.md). A line that names no page, or has an amount or a date that isn't on the page it names, has a `[check: …]` note, and the summary can't be marked checked until those notes are gone. The notes catch some mistakes, not all.
5. **I've checked it** puts the summary on the meeting's page, with who checked it.

Someone can also write the summary by hand. Without an AI binding, that is the only way, and the rest still works.

If two people have the same summary open, the second save stops and shows what the first one saved, even when both press the button in the same second.

## Turning it on

Add `reports` to the pack's `board.json`. An empty group is enough:

```json
{
  "reports": {
    "financials": { "due": 15, "from": "2027-01" },
    "management": { "due": 15, "from": "2027-01" },
    "reviewer": "the Treasurer",
    "known": ["Juniper Property Services", "Example Tree Care"],
    "insuredLimit": 250000
  }
}
```

- `financials`, `management`: the day of the next month a month's report is expected by (`due`, 1 to 28), and the first month to expect (`from`). A month that hasn't come after that day is flagged. The day is the board's own expectation unless the management agreement sets one. Use 1 for a report that comes by the end of its month. Leave one out when that report has no set day, such as a management report that only comes with meetings. Without `from`, months count from the first report added.
- `reviewer`: who looks over the questions before they go to the manager. Use a role, not a name. Default: the Treasurer.
- `known`: names that aren't owners' and stay in what is saved, such as the manager, directors and vendors. Write each in full: only the whole name stays, so an owner who shares a director's first name is still taken out. The vendors on the board's projects and in the last management report's contracts are added to these.
- `insuredLimit`: the most one account should hold, in dollars, before asking whether it's insured. Default: 250000.

Packet summaries work on any meeting's page, with or without `reports`. Drafting needs the Workers AI binding that [the Ask page](ask.md) uses, and the same `AI_MODEL`. A draft of a five-page packet took about 6 to 9 seconds and 20 neurons, of the 10,000 a day that Workers AI gives for free. Cloudflare says it doesn't keep or train on what is sent ([Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)). A community can pay for a better one: see [paid-ai.md](paid-ai.md).

`npm run pack` builds the script that reads PDFs (`reader/`, with Mozilla's [pdf.js](https://mozilla.github.io/pdf.js/)) into the site's own files. Only the two pages that use it may run it. Without it, the text box takes pasted text.

## Records

`migrations/0009_reports.sql` adds `board_reports` (what was read from each report, as JSON), `board_questions` and `board_packets` (summaries, never the packet). `migrations/0010_question_files.sql` adds `board_question_files`, one row for each file that came with an answer. `migrations/0031_question_replies.sql` adds the manager's replies, apart from the board's own answers. All of these hold balances of the association, vendors' names and the board's working notes, so they belong in the records database and never in the pack or in git. Only staff can open them.
