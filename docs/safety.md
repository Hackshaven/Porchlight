# Alerts and emergencies

Three small things for the days when something happens nearby:

1. **The county's emergency posts** go on the home page by themselves, for a day.
2. **A line of the community's own** goes under a weather alert, such as "Please bring in umbrellas and trash bins".
3. **`/emergency`** says to call 911 first and who else to call, what is going on now, and what to sign up for before anything happens.

They are off until the pack has a `safety.json`, and each part works without the others. The app holds no county's address, number or wording: all of it comes from the pack. In the [demo](demo.md), a made-up county has just posted about a grass fire.

None of this is how people should find out about danger. Phones get the most serious warnings on their own, and a county's own alerts reach people who signed up. The page says so, and its most useful link is the one to sign up.

## Set it up

```json
{
  "official": {
    "name": "Example County Emergency Management",
    "covers": "all of Example County",
    "feed": "https://example.org/emergency/feed/",
    "page": "https://example.org/emergency",
    "hours": 24
  },
  "alertLines": {
    "Red Flag Warning": "No grills, fire pits or smoking on the common areas until this ends."
  },
  "intro": "Who to call, and how to hear about trouble nearby.",
  "call": [
    { "name": "Police, when it isn't urgent", "phone": "555-0110", "when": "A crime that's over, or a noise complaint.", "words": ["police", "noise"] }
  ],
  "ready": [
    { "title": "Get the county's alerts", "text": "Warnings for your own address, by text, phone or email.", "link": "Sign up for alerts", "href": "https://example.org/alerts" }
  ]
}
```

| Setting | What it is |
|---|---|
| `official` | The office that posts about emergencies: its `name` and the area it `covers` (60 characters each), the address of its RSS `feed`, its `page` for people, and how many `hours` a post shows (1 to 72; left out, 24) |
| `alertLines` | A line for each kind of alert, up to 240 characters, by the name the National Weather Service uses. Needs `"alerts": true` in `weather.json` ([news.md](news.md#weather-alerts)) |
| `intro` | Replaces the line under the page's heading, up to 300 characters |
| `call` | Up to 10 numbers. `when` says what each is for, in up to 200 characters. `words` is optional: up to 20 other names for it, such as "gas leak". The [box on the home page](ask.md) shows a number when someone types every word of its name or of one of these, and the AI helper can give it in an answer. Leave out a word that means other things too, such as "power" or "water" |
| `ready` | Up to 10 things to do ahead of time: a `title`, a `text` of up to 400 characters, and a link with its words in `link` and its address in `href` |

`when`, `text`, `intro` and the alert lines may hold **bold** and links. The page starts with the `contacts.emergency` line from `community.json`, which is also on the home page and above the request form, and ends with how to reach the manager.

Have the board read the numbers and the wording before they go up, and call each number once a year.

## The county's posts

- **Finding the feed.** Many county and city emergency offices have a news page with an RSS feed. On a WordPress site it's often the page's address with `/feed/` at the end. The app reads RSS 2.0, over `https` only. Pick a feed that is quiet on most days: everything in it goes on the home page. Check the office's terms, and don't use a list of single crimes or calls, which can name people and addresses.
- **What shows.** One card, with the headline in the office's own words, when it was posted, a line that says the post is for the whole area, and a link. Up to two earlier posts are under it. The app copies none of the post's text, and shows its headline as plain text whatever is in it.
- **When it leaves.** By itself, after `hours`. A post isn't updated here, so an "all clear" shows as the next post, above the first one.
- **When the feed doesn't answer.** The site asks at most every five minutes and waits two seconds at most. Without an answer it uses the last one for up to half an hour, and then shows no card. It never says that all is well. The log has `official-posts` with `failed` and the reason. A page that isn't a feed, such as a "back soon" page, counts as no answer.
- **A post dated in the future** waits until its time comes.
- **Saying more.** Staff see the posts at **Staff desk, News and dates**. **Write an announcement** beside one opens the form with the headline and the link filled in, for a person to add what it means here and publish. Nothing is published by itself.

## The line under an alert

Use the exact name, such as `High Wind Warning`. The Weather Service lists all of them at `https://api.weather.gov/alerts/types`. A name it doesn't use never shows, and nothing warns you about that, so check the spelling. The line starts with the community's short name, so nobody takes it for the Weather Service's own words.

The Weather Service also passes on messages that aren't about weather, such as an evacuation or a 911 outage. Those say "Public safety alert" instead of "Weather alert".

## In the code

`src/safety.ts` reads the feed, with the same rules as the weather alerts in `src/alerts.ts`. `src/pages-safety.ts` is the page, and `src/pages-news.ts` has the cards. Nothing is kept in the database.
