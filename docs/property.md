# Homes in the county's record

A county keeps a public record of every home: what it says the home is worth, and each deed when the home changes hands. With a `property.json` in the pack, Porchlight does two things with it, both for the board:

- **On the board's map**, a home's card links to the county's own pages about that home.
- **In the board room**, a page of [recorded sales](#recorded-sales) says which homes were sold, whether someone has looked into each one, and whether the fee on each sale reached the books.

Neither copies a home's value, and neither shows anything on the residents' map. Values change once a year or two, and the county's page is always the right one. On a map for everyone, a price on each house is something neighbors never asked for, even though the record is public.

**No name is read, shown or kept.** The county's record has owners' names, and `property.json` can't ask for them.

## property.json

```json
{
  "county": "Example County",
  "pages": [
    { "name": "Value", "url": "https://assessor.example.org/value?account={account}" },
    { "name": "Past sales", "url": "https://assessor.example.org/deeds?account={account}" }
  ],
  "accounts": {
    "2 Orchard Lane": "X0000102",
    "4 Orchard Lane": "X0000104"
  },
  "sales": {
    "source": "https://maps.example.org/arcgis/rest/services/Deeds/MapServer/1",
    "fields": { "account": "ACCOUNT_NO", "day": "SALE_DATE", "price": "SALE_PRICE", "paper": "DEED_NO", "deed": "DEED_TYPE" },
    "from": "2025-01-01",
    "deeds": { "WD": "Warranty deed", "QC": "Quitclaim deed" },
    "fee": { "name": "Garden fee", "percent": 0.25, "lines": ["4300"], "fund": "1050", "source": "Declaration 7.4" }
  }
}
```

- `county`: who keeps the record, as the page names it.
- `pages`: up to three of the county's pages about one home, each with a short name for its button. `{account}` stands for the home's account number. Pick pages that open without signing in. Leave `pages` out for no links.
- `accounts`: the county's account number for each home. With a [map](map.md), each address must be written as it is there, and the build names one that isn't.
- `sales`: turns on the page of recorded sales. It shows with the [money pages](money.md), so `board.json` needs `reports`. Leave it out for links alone.
  - `source`: the county's public table of deeds. Many counties publish theirs with ArcGIS, and this is the address of the one layer or table, ending in its number. Open it in a browser to see its columns.
  - `fields`: what the table calls the account number, the day, the price, the deed's own number (`paper`) and, if it has one, the kind of deed. These are the only columns asked for. The build refuses a column with "name", "owner", "grantee" or the like in it, since it may hold a person's name.
  - `from`: deeds from before this day are left out. The start of last year is a good first one.
  - `deeds`: what the county's codes for kinds of deed mean. A code that isn't here shows as it is.
  - `fee`: what an owner pays the association at a sale, if there is something. `percent` is a share of the price, `lines` are the budget lines it lands on in the manager's report, `fund` is the bank account it belongs in when the rules keep it apart, and `source` is where the rules say so.

Before you use a county's table, read what the county says about using its data.

## Recorded sales

`/desk/board/money/sales` is for staff whose [role](accounts.md#roles) opens money. It has three parts.

**To look at** has each deed from the last six months that nobody has looked at. A new deed is a reason to ask a few things: is there a new owner, does the last one still sign in here, did the fee come in, and has anyone said welcome? Many deeds have no price. Those are often a move into a trust or within a family, and the same people may still live there. Whoever looks writes down what they found, without names, and presses **I looked at it**. Until then the desk's front page has a card about it.

**Did the fees come in?** sets the fees on each year's sales beside the lines they land on in that year's latest [report](reports.md). A sale counts once it's 45 days older than the report, because the books take a while. One from the last weeks of a year counts in the next year, unless that year's lines already had enough for it. When a `fund` is named, the page also says what that account held at the start of last year, or in the first report since, and what it holds now. Two things become a suggested question for the manager, and neither names a home:

- a year's lines hold less than the fees that were due, or
- the account grew by less than the fees it should have had.

Both have ordinary explanations. Some sales owe no fee: tick **No fee was due on this one**, and it stops counting. The account may have been spent from. And the lines may hold other money, so a year with nothing missing isn't proof that every fee came in. This part is the board's own check on the books, so it shows only to someone whose role opens contracts, as the suggested questions do. A question about it is suggested only to someone who can open money too.

**All of them** lists every deed since `from`.

## Keeping it up to date

`scripts/sales.ts` reads the county's table and writes the changes as SQL. Run it from the settings repository once a month, on a schedule in GitHub Actions like the [weather's](climate.md#keep-it-current):

```yaml
on:
  schedule:
    - cron: '23 14 5 * *' # the 5th of each month
  workflow_dispatch:
```

```sh
npx wrangler d1 execute DB --remote --json --command "$(node scripts/sales.ts --have-query)" > have.json
node scripts/sales.ts --have have.json --out sales.sql
npx wrangler d1 execute DB --remote --yes --file sales.sql
```

`PACK_DIR` says which pack to read. `node scripts/sales.ts --try` reads the table and says how much is there without writing anything, which is a good first step. Some counties turn away requests from data centers, so try it from GitHub Actions too before you count on it.

- When the county corrects a deed, the page follows, and asks for another look. Someone who had the old one open can't save over it: they see the new one first. A deed the county takes back leaves the page.
- When the table can't be read, or has nothing about any of the homes, the run fails and nothing changes.
- The log has counts and no addresses or prices.
- If nothing has been read for more than 45 days, the page says so.

## Records

`migrations/0033_property_sales.sql` has two tables. `property_sales` has a row for each deed: the home's account number, the day, the kind of deed, its number, its price, and what staff said about it. `property_reads` has when the county was last read. They live in the records database, never in the pack or in git, and `npm run backup` copies them. AI agents can't read the page, and no AI is used.

The links and the arithmetic are in `src/property.ts` and the page in `src/pages-sales.ts`. The demo's county, deeds and fee are made up.
