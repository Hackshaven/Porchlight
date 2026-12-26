# News and dates

What the site tells everyone without being asked: announcements and weather alerts at the top of the home page, and a calendar of dates that people can keep in their own calendar app.

Staff write both at **Staff desk, News and dates** (`/desk/news`). It takes a [role](accounts.md) that opens News and dates.

## What people see

- **The home page** starts with weather alerts, announcements and the next three dates. With nothing to show, the block isn't there.
- **`/calendar`** lists every date ahead by month. Each has a link that adds it to Google Calendar and a file for Apple Calendar or Outlook.
- **`/calendar.ics`** is the calendar's address for calendar apps. Someone who follows it gets new dates and changes by themselves. The calendar page has a button for Apple Calendar, a link for Google Calendar, the steps for Outlook, and a **Copy** button beside the address. Google and Outlook ask for changes about once a day, and no setting here makes them ask sooner.

Anyone who can open the site can read all of it. Leave out names, addresses and anything only owners should know.

## Announcements

Write a title and a few sentences, choose the first and last day, and press **Publish**. It shows on those days and leaves by itself. Without a choice it shows for 30 days. **Save as a draft** keeps it with staff, and **Take it off the home page** turns one that's out back into a draft.

A link can fill in the form, for a tool that suggests announcements: `/desk/news/new?title=…&body=…&show_from=2027-02-01&show_until=2027-02-08`. Add `&spot=dog-park&pin=event` for a place on the map. Nothing is saved until a person presses a button.

## The residents' calendar

Turn it on in the pack's `community.json`. `{}` is enough, and `intro` replaces the line under the page's heading (400 characters at most):

```json
"calendar": { "intro": "Owners are welcome at every board meeting. For the link, [email Sam](mailto:manager@example.org)." }
```

It is separate from [the board's own calendar](board.md), which stays with the board. A board meeting gets on the residents' calendar only when someone picks it on the desk, and residents see the words written there, never the board's title or notes. Other dates, such as a potluck, are added one at a time.

When the board moves a meeting that residents can see, gives it another time or cancels it, the desk and the meeting's own page say so. Residents keep seeing the old day until someone changes it. Change the date that is there instead of adding a new one, so it moves in people's calendar apps too.

A link can fill in this form too, with the meetings already picked: `/desk/news?pick=D-2&pick=D-6&title=Board+meeting&place=Online#h-meet`.

### If the site is behind a sign-in

Calendar apps can't sign in, so they get the sign-in page instead of the calendar. In Cloudflare Zero Trust, edit the Access application in front of the site, go to **Destinations**, **Manage public paths**, and add `/calendar.ics`. Anyone who has that address can then read the residents' dates, and nothing else opens. The page shows `SITE_URL` from the settings as the start of the address, or the address the visitor used when that isn't set.

## On the map

With a [3D map](map.md) that isn't only the board's, an announcement or a date can say where it is. Open **Show it on the map** on its form, tick the places or choose a home, and choose the kind of pin: event, maintenance, snow and parking, or news. Use it for a potluck on the green, water that is off at one building, or guest parking that has been plowed.

- An announcement has its pins on the days it shows. A date has them from 60 days ahead until its day is over. Nobody has to take a pin down.
- The pin's card says what is going on and links to the announcement or the calendar, and those link back to the map. The map's plain list starts with the same news, under "Happening now".
- A date with no "Where" gets the names of its places, except a place that only residents see.
- The choices are the places in the pack's map, and the homes. A place only the board can see isn't offered. If a place leaves the map, its pins go too and the news stays.
- A meeting picked from the board's calendar has no pin until someone opens that date and adds one.

A pin by a home says that something is happening there. Use it for work outside, never for something about the people who live in it.

## Weather alerts

Add `"alerts": true` to the pack's `weather.json` ([climate.md](climate.md)). The home page then shows the watches, warnings and advisories that are on at the pack's `at` point, worst first, with a link to the National Weather Service's own page. They cover the United States only.

The site asks `api.weather.gov` at most every five minutes, only sends it the community's location, and waits two seconds at most. If there is no answer it uses the last one for up to half an hour, then shows none. The home page is never the way to find out about danger: phones get the most serious warnings on their own.

A pack can add a line of its own under an alert, put the county's emergency posts beside them, and have a page that says who to call: [safety.md](safety.md).

The home page can show the weather now as well, in words and in its banner: [banner.md](banner.md).

## Where it is kept

Migration 0026 adds the tables `announcements` and `public_dates`, and 0029 adds the places each is at. `src/news-map.ts` turns those into pins. `src/news.ts` reads and writes them, `src/alerts.ts` asks for the alerts, and `src/news-routes.ts` has the addresses.
