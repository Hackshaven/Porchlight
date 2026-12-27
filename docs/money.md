# The money pages

**Money** (`/desk/board/money`) is the part of [the board room](board.md) that answers four questions: are we spending what we planned, how long will the reserves last, what does the insurance cover, and where is the money kept? It's a prototype, like the rest of the board room.

It's on when `board.json` has `reports`, because balances and spending come from the manager's monthly financial reports ([reports.md](reports.md)). Everything else on these pages is written down by the board, from the budget, the reserve study, the insurance policy and the bank's letters.

Three rules hold on every page:

- **Each page says where its figures come from**, with a link to the report and its date. A report that is late is named.
- **What nobody has found stays unknown.** An empty box shows as "Unknown". Nothing is worked out from it without saying so.
- **No owner is named.** The app never keeps the pages of a report that list owners and what they owe.

Only staff whose [role](accounts.md#roles) opens money can see these pages. Vendors' names and prices show only to a role that opens contracts too. So do the board's own notes, unless the role can change these pages: a note can say what the board hasn't asked the manager yet. Someone such as the manager, who can only look, gets the figures without the notes, on the page, in its history and in the spreadsheet of a dues plan. A document linked or added there shows to everyone who opens the page. A read-only viewer token sees them without the forms, and [people's own AI agents](agents.md#parts) can read them, all but the dues, only once an administrator opens money to agents. No AI is used here.

## Budget

`/desk/board/money` sets each line of the budget beside what was spent, from the latest report. The bar on a line is the share of the year's budget that's used, and the thin line across it is where the budget says it should be by now. The five lines furthest over and under, by $250 or more, are named at the top. Earlier years that have a report are a click away, and `/desk/board/money/budget.csv` downloads the year on the page.

**Where the year may end** is what was spent so far, plus what the budget still has for the months left. It's an estimate, and a simple one:

- A line that is over stays over. The months left are counted at what they were budgeted.
- A yearly bill that has been paid gets nothing added. The page takes a line for one when 90% to 125% of its budget is spent and one month holds 80% of that. This matters where a budget spreads a premium over twelve months and the bill comes once.
- A line with no budget stays at what was spent.
- December's report has results, so there is no estimate.

Money moved from operating into reserves is listed apart from income, because some reports show it there as a minus.

A contract shows under each line it names in its **Budget lines** box on the [Contracts page](board.md#contracts), with its price for a year. One with no dates counts from the [year of its price](board.md#price-history) until a newer one for the same thing takes over.

## Dues

`/desk/board/money/dues` plans next year's budget and shows what each home would pay. You write down your own kinds of homes and who shares which costs. [dues.md](dues.md) covers it.

## Reserves

`/desk/board/money/reserves` has a card for each reserve fund, and the work due in the next three years. Add a fund for each pool of money the association keeps apart, such as one for buildings and one for grounds.

A fund needs:

- **Its accounts**, by their numbers in the manager's balance sheet. The balance comes from the latest report, so it's never typed. An account the report doesn't have is named, and so is reserve money that no fund counts.
- **Money there that isn't the fund's**, such as a bill that operating paid for and is owed back. It's taken off.
- **What goes in each year**, from the approved budget, and how much that rises.
- **The interest it earns and how fast prices rise.** A reserve study states both.
- **Its work**: what has to be repaired or replaced, the price and the year that price is from, when it's next due and how often it comes around. The component list of a reserve study has all of these.

A fund's page then goes year by year, 30 years past this one:

- The first row is what's left of the report's year. Money going in and interest count by the month, and work due that year counts in full.
- Each price rises from its own year to the year of the work.
- Work that was due before this year and isn't done counts in the first whole year. After doing it, change its next year.
- Interest is on what the year starts with. The amount going in rises from the first whole year on.
- Work with no price or no year can't be counted, and the page names it. A percent nobody wrote down counts as 0%, and the page says that too.
- Work that comes after the last year isn't counted either. The page names it, because the money for it has to build up before then.

The page says the first year the fund runs short and by how much, and the smallest yearly amount, to the next $100, that would last. **Try other numbers** works the same table out with a different amount, rise, interest or price rise. With a first year for the amount, what the fund has written down goes in until then. It saves nothing, and the address holds the numbers, so a link shows someone else the same thing. The spreadsheet download has the numbers on the page.

With the balance the last study planned for a coming year, the page also says how far from the plan the fund is.

**This is arithmetic, not a reserve study.** Nobody has looked at the roofs. It helps a board see whether a study is due, what a delay costs and what to ask, and its prices are only as good as the study or the bids behind them.

## Insurance

`/desk/board/money/insurance` starts with the policies, which are kept with the [contracts](board.md#contracts): any contract that says "insurance" in what it's for. Each shows its price, its dates, the copy on file, and what its budget line has.

Below them the board writes down what is covered, one row for each thing, with what the policy pays up to and what the association pays first. A deductible is an amount or a share of the limit. For a share, the page works out what it comes to if all of it were lost, which is often far more than people expect of a wind and hail deductible.

Two more lists matter as much: **what isn't covered**, and **what nobody has found out**, to ask the agent. When a policy starts after something here was last looked at, covered or not, the page asks for another look. Open the row, find it in the policy, and change it or press **It still holds**, which records the day.

The policy decides what is paid. This page is a summary to find the right page of it faster.

## Accounts

`/desk/board/money/accounts` lists the bank accounts in the latest report with their balances. Open one to write down its bank, its interest rate, when a CD comes due, and whether the bank spreads the money among others. A CD whose name in the report has a date, such as "CD 0177 02/20/27", shows that date until someone writes one down.

**At each bank** adds up the accounts at one bank and compares them to the $250,000 the FDIC insures there for one association ([fdic.gov](https://www.fdic.gov/resources/deposit-insurance/brochures/insured-deposits)). Two brands of the same bank share one limit, so give them the same name. Some banks place larger balances with others so that all of it is insured, and the page counts that money apart once someone has written down that it does.

A CD with its date written down gets a card on the desk's front page 45 days before it comes due, so the board decides what happens to it and not the bank. The front page never reads a report's figures, so a date that is only in an account's name doesn't.

## Sales

With `sales` in the pack's `property.json`, `/desk/board/money/sales` lists the homes the county recorded a deed for, and sets the fee on each sale beside the manager's report. [property.md](property.md#recorded-sales) has the details.

## Files

A fund, a piece of work, a coverage and an account can each hold [files and links](board.md#files), such as the reserve study, a bid, the policy or a CD's certificate. Whoever can open the money pages can open them, the manager included when that role has money. Keep a paper that isn't for everyone there somewhere else.

## Records

What the board writes down lives in the records database (`migrations/0021_money.sql`), never in the pack or in git: `money_funds`, `money_work`, `money_cover` and `money_accounts`. Each has the same history, archive and stop when two people save at once as projects have, with its changes in `board_changes`. Amounts are in cents and percents in hundredths, and an empty column means unknown.

The reading and saving is in `src/money-records.ts`, the arithmetic in `src/budget.ts` and `src/reserves.ts`, and the pages in `src/pages-money.ts`, `src/pages-reserves.ts` and `src/pages-insurance.ts`. The demo's numbers, in `demo/money.ts`, are made up.
