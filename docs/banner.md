# The weather on the home page

The home page can show what it's like outside: the temperature, the sky and the wind from the nearest weather station, and a banner that matches. The sun crosses it by day, the real moon stands in it at night, it rains and snows when it does outside, and a pack can add pictures for some days of the year. In the [demo](demo.md), the About page has links to try them.

It has two parts, and a community can use the first without the second:

1. **The words.** Name a weather station, and the home page says "39°F, light snow, wind from the west at 6 mph", with the station's name and the time of the reading.
2. **The banner.** Give the pack a banner in layers, and the app draws the sky behind it.

Without a reading, because the station is quiet or the Weather Service doesn't answer, the home page has its usual banner and no words.

## Set up the words

Add the nearest stations to the pack's `weather.json` ([climate.md](climate.md)):

```json
"now": [
  { "id": "KXYZ", "name": "Example airport" },
  { "id": "KZYX", "name": "Second airport" }
]
```

- One to three stations, the best one first. The page uses the first that has a good reading from the last hour, so a second one covers for the first.
- The United States only. Find stations at `https://api.weather.gov/points/39.0,-103.0/stations`, with your own latitude and longitude. Airports are best: they report the clouds, rain and snow. Many smaller stations report only temperature and wind, and those are passed over. To see what one says, open `https://api.weather.gov/stations/KXYZ/observations?limit=6`.
- `name` is what people see, up to 40 characters.

The site asks `api.weather.gov` for the reading at most every five minutes, and waits two seconds at most. The newest reading often comes in with holes that are filled later, so the page takes the newest complete one of the last six. One over two hours old isn't shown. The weather at an airport a few miles away can differ from the weather outside your door, which is why the page names the station.

## Set up the banner

In `theme.json`, `art.homeBanner.weather` names the layers:

```json
"homeBanner": {
  "file": "art/home-banner.svg",
  "focus": "84% 50%",
  "rise": 15,
  "weather": {
    "land": "art/banner/land.svg",
    "snow": "art/banner/snow.svg",
    "lights": "art/banner/lights.svg",
    "horizon": 28,
    "sun": { "left": 75, "size": 5 },
    "extras": [
      { "file": "art/banner/lights-december.svg", "days": ["12-01/01-01"], "when": ["night"], "move": "twinkle" },
      { "file": "art/banner/squirrel-scarf.svg", "when": ["snow"], "move": "bob", "group": "squirrel" },
      { "file": "art/banner/squirrel-umbrella.svg", "when": ["rain"], "move": "bob", "group": "squirrel" }
    ],
    "fireworks": ["07-04", "12-31/01-01"]
  }
}
```

- `land` (required): your banner with nothing where the sky was. Use an SVG, or a PNG with a transparent sky.
- `horizon` (required): where the land meets the sky, in percent of the picture's height from its bottom.
- `snow`: the same picture with snow on the ground. It shows while it snows, not for as long as snow lies.
- `lights`: what shines after dark, such as windows. The app darkens the land at night by itself, so no night picture is needed.
- `sun`: how far from the left of the page, in percent, and how big, in percent of its width. It starts at 78 and 4.4. `moon` takes a `left` of its own, for when a tree or a roof stands in the way.
- `extras`: up to 40 pictures laid over the land, in this order.
- `fireworks`: days with fireworks after dark.

Every layer has to be the same size as `land`, with its drawing in the place where it goes. The rest of `homeBanner` works as before, and `file` is still the banner when there is no reading.

### Extra pictures

Each has a `file`, and shows when everything it asks for is so:

| Field | Takes |
| --- | --- |
| `days` | A list of `"07-04"`, `"10-25/10-31"` (from one day to another, also over New Year) and `"thanksgiving-week"`. Any day when left out |
| `when` | `day`, `night`, `clear`, `partly`, `cloudy`, `rain`, `snow`, `thunder`, `fog`, `smoke`, `wind`, `hot`. All of them have to be so. `night` starts when the sun sets. `clear`, `partly` and `cloudy` mean dry. `wind` is 20 mph or gusts of 30, and `hot` is 88°F |
| `move` | `twinkle` (lights), `bob` (an animal), `cross` (something in the sky) or `blow` (leaves). Still when left out. Give lights two pictures with `twinkle` and they take turns. What shouldn't blink, such as the wire they hang on, goes in a third one without it |
| `group` | Of the pictures in one group, only the first that fits shows, so an animal wears one coat at a time |

Keep the days to ones that everybody can enjoy, or that belong to the neighborhood. A picture says nothing to people who can't see it, so never put news in one: that's what [announcements](news.md) are for.

## See it before it happens

Anyone can open the home page with a made-up sky:

- `/?weather=snow`: `clear`, `partly`, `cloudy`, `rain`, `snow`, `storm`, `fog`, `smoke`, `hot` or `wind`
- `/?time=night`: `dawn`, `day`, `dusk` or `night`
- `/?day=12-24`: any day of the year

They go together, such as `/?weather=snow&time=night&day=12-24`. The page then says that it's a preview and isn't the weather now. Alerts that are really on still show, and a severe one still turns the fun off.

## What it takes care of

- **Danger comes first.** While a severe or extreme alert is on (`"alerts": true`, [news.md](news.md#weather-alerts)), the extra pictures and the fireworks stay away, and the alert is the first thing in the weather box.
- **Motion.** Nothing moves for people who asked their device for less motion. Everyone else has a small pause button in the banner's corner, which turns into a play button, whenever something in the scene moves. On a calm day nothing does, so there is no button: a button that seems to do nothing looks broken. So whatever moves has to move enough to be seen on a phone, or stay still. Anything that moves by itself for more than five seconds needs one ([WCAG 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)). A keyboard reaches it, and a screen reader says what it does. It's a checkbox, so it takes no script. Lightning flashes once every nine seconds, far below the three flashes a second that can cause seizures.
- **Reading.** The sky behind the text is darkened toward your `header` color until `tint` and `onBrand` reach 4.5 to 1 on it. In high contrast mode there is no sky.
- **Screen readers** hear the words and skip the drawing.
- **Privacy and weight.** There is no script. The browser asks only this site for pictures, and only for the ones in today's scene. The station's reading is fetched by the site, so visitors never contact the Weather Service.

## How it works

`src/weather-now.ts` reads the station, from the airport's own report where there is one, since the Weather Service's reading of it often has holes. It also works out the sun and the moon from the pack's `at` point, without asking anyone. `src/banner.ts` draws the scene as HTML and CSS. `src/alerts.ts` does the asking and keeps the last answers. `test/banner.test.ts` checks each scene, and that text can be read on it.
