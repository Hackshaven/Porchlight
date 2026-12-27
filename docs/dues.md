# The dues planner

**Dues** (`/desk/board/money/dues`) turns next year's budget into what each home would pay. It's one of [the money pages](money.md), so it's on when `board.json` has `reports`, and only staff whose [role](accounts.md#roles) opens money can see it.

Every association splits its costs in its own way, so nothing about yours is in the code or the pack. You write three things down in the app, and they stay in your own database:

1. **Your kinds of homes.** Homes that all pay the same dues are one kind. You name them, and there can be one kind or a dozen.
2. **Who shares which costs.** A group is a set of costs that the same homes pay in the same way.
3. **A year's costs**, each in a group.

The board still adopts the budget. The planner does the arithmetic, checks it, and prints the page that goes to owners. No AI is used here, and nothing is sent to anyone.

## Who pays what

`/desk/board/money/dues/rules` holds the rules. They come from your declaration and its amendments, so write down where each one is from. If two readings of a rule are possible, that's a question for the association's attorney, and not one this page can settle.

A group says how its cost is split:

| Split | What a home pays | Needs |
|---|---|---|
| Equally | The same as every other home in the group | How many homes there are |
| By square feet | A home twice the size pays twice as much | The square feet of one home of each kind |
| By share of ownership | The share the declaration gives each home | One home's share, such as 0.6849% |

Shares of ownership don't have to add up to 100%. The cost is split over the homes that pay, by their shares.

Then it says which homes pay. A kind that isn't ticked pays nothing for that group, as houses may pay nothing for a rowhome's roof. A kind can also pay **part of a share**, as some declarations say for homes that look after more by themselves. When one does, tick who **covers the difference**. The form won't save without it, because that money would have nobody to pay it.

A change to the rules changes every draft. A plan the board adopted keeps the rules it had.

### An example by hand

Ten homes: six rowhomes of 2,000 square feet, and four flats of 1,500.

**Grounds** cost $12,000 a year, split equally. A flat pays 75% of a share, and the rowhomes cover the difference.

- A full share is $12,000 ÷ 10 homes = $1,200.
- A flat pays 75% of that, $900. Four of them leave 4 × $300 = $1,200.
- Six rowhomes cover it, $200 each. So a rowhome pays $1,200 + $200 = $1,400.
- Check: 6 × $1,400 + 4 × $900 = $12,000.

**Insurance** costs $9,000 a year, by square feet.

- All the homes together are 6 × 2,000 + 4 × 1,500 = 18,000 square feet, so it's $0.50 a square foot.
- A rowhome pays $1,000 and a flat pays $750.
- Check: 6 × $1,000 + 4 × $750 = $9,000.

A rowhome's year is $1,400 + $1,000 = $2,400, which is **$200.00** a month. A flat's is $900 + $750 = $1,650, which is **$137.50** a month.

Another $1,000 a year for the grounds would add $9.72 a month for a rowhome and $6.25 for a flat. The page has a table of this for every group, because it helps a board weigh one cost against another.

Dues are rounded to the cent once, at the end, for each time they're billed. That can be every month, every three months, every six months or once a year. When you change it, what homes paid the year before is shown for the same length of time.

## A year's costs

**Start a plan** asks which year it's for and what it starts from:

- **This year's budget**, from the manager's latest report. Each line with a budget comes over, and what's left is to choose who pays for it. Income other than dues comes over too, and lowers the dues. Money for reserves comes from the report if it's there, and from [the reserve funds](money.md#reserves) if it isn't.
- **Another plan.** Its costs and who pays for them are copied. From last year's plan, what homes pay now becomes the year before. From one for the same year, it's a second look, such as "More for reserves". Give each a name to tell them apart.
- **Nothing**, to add each cost yourself.

**Change the costs** has every cost on one page. Beside each one is this year's budget, where the year may end (the same guess as on [the Budget page](money.md#budget)), and the price of a contract that names the same budget line. Those are there to compare. They don't fill the box in, because a new price is a decision. Saving is all or nothing: if someone else changed one of the same costs since you opened the page, nothing is saved, and what you typed is still there.

To drop a cost, make it $0, so this year's total stays right. Each cost has a page of its own too, for notes, its lines in the manager's report, the reserve fund it goes to, its own yearly rise, and the heading it's counted under on the page for owners.

## Checks

The plan checks itself, and says where to go when something needs a look:

- **Dues match the costs.** What every home pays, added up over the year, comes to what the dues have to cover, except for rounding to the cent.
- **Every cost has someone paying it.** A cost in no group, a group that can't be split because a size is missing, a cost with no amount, and a kind of home that would pay nothing are each named.
- **The rules give this year's dues.** If someone wrote down what homes pay now, the page puts this year's budget through your rules. When both come to the same, the rules are right. When they don't, a count, a percent or a cost is off. This is the check that finds the most.
- **Each reserve lasts.** The amount the plan puts into a fund goes into [that fund's forecast](money.md#reserves) from the plan's year on. Until then, what the fund's own page counts on goes in. Work with no price or year yet can't be counted, so the page names it and doesn't call the fund fine. It also says when a fund's balance isn't in the latest report, and names work that comes after the forecast's last year. If the fund runs short, the page says when, what yearly amount would be enough, and what that adds to each home's dues.
- **Nothing in the manager's report was left out.** A line of the report with $250 or more spent or budgeted that no cost names is listed, with a link that adds it. So is other income of $250 or more that the budget counts on, because it lowers the dues. Money moved to the reserves is listed only when no cost in the plan goes to a fund. When one does, the check on that fund says whether it's enough.

A check that passes doesn't mean the numbers are wise. It means they add up.

## The next five years

Each cost goes up by its own percent, or by the one for everything. **Try these** works the table out with other percents and saves nothing. It's a rough look: it doesn't know about a roof that comes due or a contract that ends.

## The page for owners

`/desk/board/money/dues/1/owners` is one page with what each kind of home pays, what the money is for, and how the costs are shared. Print it or save it as a PDF from your browser. It says "Draft, not adopted" until the board adopts the plan. Costs with the same heading are added up there.

What an owner has to be told about a budget, and how long before a vote, is in your governing documents and your state's law. This page doesn't know either.

## In a spreadsheet

Some people would rather work in Excel or Google Sheets. **Download as a spreadsheet** on a plan's page gives them a workbook (`/desk/board/money/dues/1.xlsx`) with the whole calculation in it as formulas, so the dues change as they type:

- **Dues** is what each home pays, what each group of costs comes to, and whether it adds up.
- **Costs** has a row for each cost, with this year's budget and where the year may end beside it. The yellow cells are the ones to change. There are 25 empty yellow rows for new costs, which the formulas count already.
- **Who pays what** is your rules, and each step from a rule to one home's part of a cost. Change a rule there to see what would happen.
- **Years ahead** is the plan's year and the four after it.

The formulas are plain ones that Excel, Google Sheets, LibreOffice and Numbers all have. There are no macros. Rounding is the same as on the site, so both come to the same cent. If someone's own formula leaves part of a cent in a cost, it counts to the nearest cent, as the site will save it. The cells for amounts and percents take only numbers. Anyone who can open the Money pages can download it. A plan the board adopted downloads the same way.

### Bringing a spreadsheet back

**Bring one back** is beside the download, for people who can change the plan. Choose the file, saved as an Excel workbook (.xlsx). The site then shows what the file would change: costs that are different, with the old and the new, new costs, and costs that aren't in the file. Tick what to save. The page works out the dues with what's ticked, and **nothing is saved until someone presses Save what's ticked**.

- **Only what someone changed counts.** The file remembers how each cost was when it was downloaded. If someone changed another cost on the site in the meantime, that stays. If the site has something newer than the download, the page says so and leaves that box empty.
- **The same file can come back again.** A new cost that was saved from it isn't added twice. If someone archived that cost since, the page says so and leaves its box empty. For another round of work, start from a fresh download, so the page can tell what's new.
- **A row that's gone from the file** stays in the plan. Its box is empty at first. Tick it only to take the cost off, which takes it out of this year's total too.
- **A copied row** is a new cost, even with the old one's number still on it.
- **Rules don't come back.** If the file has other rules, a different number of homes or another yearly rise, the page says which and leaves them alone. Change those on the site, where the history shows who did.
- **Saving is all or nothing.** If the plan or a rule changed while someone looked, nothing is saved, and the page shows what the file would change now. The history of each cost says "from the spreadsheet".

A file someone made by themselves works too, as an Excel workbook or a CSV file. It needs a row of headings with `Cost` (or `Name`, `Expense`, `Item`) and the plan's year, such as `2027` or `2027 budget`, and a cost on each row below. It may also have the year before, `Who pays`, `Notes` and the other headings the download has. Costs are matched by name, and an empty cell changes nothing. Rows that look like totals are left out, and the page says which. Money that comes in has a minus.

A file can be up to 3 MB with up to 1,000 costs, in the first 5,000 rows and 200 columns. The old `.xls` format and files with a password can't be read.

## After the vote

**The board adopted it** writes down the day. From then on the plan's costs can't change, and it keeps a copy of the rules, so a later change to a count or a percent doesn't touch it. **Make it a draft again** undoes that, and the history shows both. If someone changes a cost or a rule while you have the page open, the vote isn't written down. The page comes back with the new dues, so that the board's day is only ever put on numbers someone saw.

## Records

`migrations/0039_dues.sql` has the tables: `money_homes`, `money_groups`, `money_plans` and `money_lines`. They work like [the other money records](money.md#records), with the same history, archive and stop when two people save at once. No home's address and no owner is in them.

`src/dues.ts` is the arithmetic, with no database and no pages in it. `src/dues-checks.ts` is the checks, `src/dues-records.ts` starts and saves plans, `src/pages-dues.ts` is the pages and `src/dues-routes.ts` the addresses. `src/dues-sheet.ts` makes the spreadsheet, `src/dues-import.ts` reads one, `src/pages-dues-sheet.ts` shows what it would change, and `src/xlsx.ts` writes and reads Excel files for any page. The tests work out every formula and compare it with the site's own answer. The forms are the ones in `src/money-records.ts`. The demo's rules and numbers, in `demo/dues.ts`, are made up.

People's own [AI agents](agents.md#parts) can't read the dues planner, even with money opened to them.
