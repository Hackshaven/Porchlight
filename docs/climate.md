# Weather in the board room

A board pays for snow by the inch, books painters by the season and argues with insurers about hail. The records that settle those questions are public, and for most of the United States they go back decades. With a location in the pack, Porchlight fills in from them, so a new site doesn't start blank:

- **Snow and hail days on the board calendar** (`/desk/board/calendar`). Each morning with a tenth of an inch or more shows its depth, and whether it was deep enough to shovel or plow under the snow agreement of that date. Hail days show the largest stone reported within 3 miles. Weather shows on the month view only, not in the list, the calendar files or the live links, which carry the board's own dates.
- **A page for each day** (`/desk/board/calendar/weather/2027-01-09`). Every gauge's reading and how far away it is, the rest of the storm if it lasted several mornings, and a box to write down what was billed for it. Every version of that note is kept.
- **The climate page** (`/desk/board/climate`). What the records mean for the board's decisions: snow days in a usual winter at each shovel depth, snow bills beside the gauges, freeze dates for the sprinklers, rain and heat this season, the months with good days for paint, stain and concrete, wind, hail and flooding. Each section says how far its numbers run and where they come from. A section without records near the community is left out.

Only people who can open the board room see any of it. It describes past weather: it isn't a forecast, and it isn't proof for an insurance claim.

## Turn it on

1. Add a `weather.json` to the pack. The location is all it needs:

   ```json
   { "at": [39.0, -103.0] }
   ```

   The board room has to be on too ([board.md](board.md)). Add `"alerts": true` to show weather alerts on the home page as well ([news.md](news.md#weather-alerts)), and `now` to show the weather there ([banner.md](banner.md)); neither needs the steps below.
2. Fill the database, after its migrations are applied:

   ```sh
   PACK_DIR=../my-settings/pack npm run weather -- --out weather.sql
   npx wrangler d1 execute DB --remote --file weather.sql
   ```

   The first run downloads about 700 MB, takes a few minutes and writes about 100 KB. It needs no key or account.
3. Run it again each morning (below), so the numbers stay current.

## Settings: weather.json

```json
{
  "at": [39.0, -103.0],
  "agreements": [
    { "label": "2026-29 agreement", "from": "2026-10-01", "to": "2029-05-15", "shovel": 2, "plow": 5, "emergency": 10 }
  ],
  "marks": [{ "day": "2018-04-20", "label": "New roofs, 2018" }],
  "notes": {
    "written": "2026-12-15",
    "sections": {
      "freeze": { "points": ["**Drain the sprinklers in the first week of October.** Example Landscaping needs two weeks' notice."] }
    }
  }
}
```

- `at` (required): the latitude and longitude of the middle of the community.
- `near`: how many miles around it a rain or snow gauge counts. Without it, the script starts at 1.5 miles and widens to 3, 5, 10 or 15 until at least three gauges still report and the record goes back 15 years.
- `skip`: NOAA IDs of gauges, stations or airports to leave out, for one that reads wrong.
- `agreements`: the depths in the snow agreements, in inches, and the days each one covers. The calendar and the day pages judge a day by the agreement in force that day (the later one, when two overlap). The climate page counts snow days for each shovel depth, so a board can see what a change would mean. Without any, it shows 2 and 3 inches.
- `marks`: up to 4 days to mark on the hail chart, such as when roofs were replaced.
- `notes`: what the numbers mean for this board, in its own words, with the day they were `written`. `sections` holds up to 8 `points` for each of `snow`, `bills`, `freeze`, `season`, `work`, `wind`, `hail` and `flood`, and a `title` if the heading the app writes doesn't fit. Points may hold `**bold**` and `[links](https://example.org)`. The numbers on the page change each day and the notes don't, so write what stays true and look them over once a year.

What was billed is a record, not a setting. Staff write it on a day's page, and it stays in the database.

## Keep it current

Give the script what the database holds, and it writes only what changed. In a settings repo, a scheduled GitHub workflow can do it with the same token that deploys:

```yaml
on:
  schedule:
    - cron: '41 13 * * *' # any hour works: NOAA posts new readings once a day, in the evening
  workflow_dispatch:
```

```sh
npx wrangler d1 execute DB --remote --json --command "$(node scripts/weather.ts --have-query)" > have.json
node scripts/weather.ts --have have.json --out weather.sql
npx wrangler d1 execute DB --remote --yes --file weather.sql
```

A morning's run takes about a minute and downloads about 130 MB. A source that can't be reached leaves its part of the page as it was, with a warning in the log, and the rest still comes in. The run fails only when the rain and snow gauges can't be read. If nothing has come in for more than four days, the climate page says when it was last refreshed.

| What | From | New numbers |
| --- | --- | --- |
| Snow and rain | [GHCN-Daily](https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily), mostly volunteers of the CoCoRaHS network | Daily, 2 to 3 days behind |
| Heat, latest freeze | GHCN-Daily, up to three stations within 30 miles | Daily, a few days behind |
| Freeze dates | NOAA's 1991 to 2020 normals for those stations | Every ten years |
| Good working days | GHCN-Daily, whole years only | Each January |
| Wind | [GHCN hourly](https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly), the two nearest airports that report gusts | Read weekly |
| Hail and floods | NOAA's [Storm Events Database](https://www.ncei.noaa.gov/stormevents/), since 2001 | Checked daily, but NOAA posts them 3 to 4 months late |
| Flood zones | FEMA's [National Flood Hazard Layer](https://www.fema.gov/flood-maps/national-flood-hazard-layer), within 1,000 feet of `at` | Checked daily |

These cover the United States. A place outside it has no gauges here, and the run says so.

## How the numbers are worked out

The rules are in `src/weather-facts.ts`, without any downloading, so they can be read and tested on their own.

- **A day's snow or rain is the middle reading** of the gauges that reported, so one odd gauge doesn't move it. Readings that NOAA flagged as wrong are left out. Volunteers read their gauges at about 7 AM, so most of what a day shows fell the day before. The calendar shows snow on the morning it was read.
- **A winter** runs from July through June. It counts once it's over and at least 90% of its days from October through May have a reading. Snow days outside those winters still show on the calendar.
- **The rain season** runs from April 1 through October 31. The page compares it with the same days of other years, and keeps last year's until May. A season counts only with a reading on at least 90% of its days so far.
- **A missing reading is never taken for a dry or clear day.** It ends a dry spell, and it keeps a day from counting as a good working day. A day's page says "No snow" only when a gauge has a snow reading for that day, and "No hail or flood was reported" only for days NOAA's storm reports have reached.
- **Working days** follow what each job needs. Paint: a high of 50 to 100°F, nights of 35°F or more, a dry day and no real rain the day before. Stain: the same, no hotter than 90°F. Concrete: both nights at 40°F or more, and little rain.
- **An airport's day** runs on local time, though its records run on Greenwich time.
- **Damaging wind** is a gust of 58 mph, the National Weather Service's line for a severe storm.
- **Hail and flood reports** exist only where somebody reported one, and people report more than they used to. A gap in them doesn't mean nothing happened.
- **Flood zones** are the ones that touch a square around the community. Which buildings are inside takes a closer look at FEMA's map. If you have a [3D map](map.md#flood-zones), it can show them.

## Records

`migrations/0016_weather.sql` has three tables. `weather_days` (a row for each snow, hail and flood day) and `weather_facts` (a row for each part of the climate page) are copies of public records: the script fills them and the app only reads them. `weather_notes` holds what staff wrote about a day, and a refresh never touches it. The demo's weather is made up in `demo/weather.ts`.
