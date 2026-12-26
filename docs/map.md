# The 3D map

A community pack can hold a 3D map of the community's own land: the homes, the ground, trees, fences, walks and any layers the association wants on top, such as snow routes, a tree list or a contractor's bid. It is not a world map. Each area is cut out at the community's edge.

The code that draws it (`viewer/`) is the same for every community. Everything about a place is data in the pack's `map/` folder. Maple Commons has a made-up one in `packs/demo/map/`; `npm run dev` shows it at `/map`, and at `/desk/map` with the board's layers. Communities with no `map/` folder have no map page and no links to one.

The map page is a page of the site like any other: the same header, page title, banner and footer, and the community's own colors and fonts from `theme` on every button, tab, pin and label. On a phone the picture stays in view while the layers scroll below it. "Full screen" gives the map the whole window.

## Getting around

The map works like the ones on people's phones:

| | Touch | Mouse | Keyboard, with the map selected |
| --- | --- | --- | --- |
| Move | Drag | Drag | Arrow keys |
| Zoom | Pinch, or the + and − buttons | Scroll | + and − |
| Turn | Twist two fingers | Drag with the right button, or with Shift or Ctrl held | Shift with the left or right arrow |
| Tilt | Slide two fingers up or down | Drag up or down with the right button | Shift with the up or down arrow |
| Go to a spot | Double-tap | Double-click | "Find a home" |

Once something is picked, turning goes around it, and its card offers "Zoom to it" and "See it from the ground". The middle of the view always stays over the community, so the map can't be dragged out of sight. The buttons keep going while they are held down.

**Walk** shows the map from eye level. Tap where to stand, or start in the middle. If something is picked, the walk starts in front of it. Drag to look around, tap the ground to go there, and use the arrow buttons (or the arrow keys, or W, A, S and D) to stroll. Homes are solid; fences and trees are not. A walk can go out on the streets drawn around the community, where many homes are seen from, but not onto a neighbor's `lot`. "Back to the map", or Escape, rises above the same spot. On a phone a walk fills the screen. The view is only as good as the map: walls with nothing drawn on them look plain, and the ground is a photo from above, so it blurs close up.

**Measure** says how far and how big. Tap two spots or more for a distance, or three corners or more for an area. The tap can land on the ground, a home or a mail shelter.

| Measuring | What it says |
| --- | --- |
| Distance | The length, how much higher the end is than the start, and the slope. If either end is on a roof or a wall, only the height difference: a spot on the ground and one on the roof above it give the roof's height. |
| Area | Square feet (and acres from a quarter acre up), the length around the edge, and how many cubic yards of mulch or rock cover it at the depth picked. |

"Use the middle" takes the spot under the mark in the middle of the picture, which is easier than tapping when the spot is small: move the map until the mark is on it. With the map selected, the arrow keys move it, Enter takes the spot under the mark and Backspace takes the last one away. The spots stay when the panel closes, until "Start over", another area or leaving the page. Nothing is saved or sent.

Lengths and areas are flat, the way a site plan shows them. The viewer corrects for the map projection, so they are as good as the map itself. With a sharp photo from above, expect about a foot either way on a distance and about 5% on an area the size of a lawn. That is enough to compare bids and order mulch, but it is not a survey: don't use it for property lines, or for anything that has changed since the photo was taken.

The gestures are in `viewer/moves.js`, the walk is in `viewer/walk.js`, measuring is in `viewer/measure.js` with its sums in `viewer/sizes.js`, and the camera itself is in `viewer/scene.js`.

## Places, directions and news

A map everyone can open is most useful for finding things: the mailboxes, the guest parking, the dog park. A layer with `"places": true` holds them ([below](#places)). Each place is in the finder, first in the plain list, and has a card with **Directions**: a link for Google Maps and one for Apple Maps. Homes have the same links, on the map and in the list. Nothing is sent to either until someone taps one, and then only the spot.

`/map?at=dog-park` opens the map at a place, by its `id`, with its card open. A home's is its address: `/map?at=home-12-cider-lane`. Put these links in an answer, an announcement or an email.

Staff can also put news on the map: an event at the dog park, paving in front of four homes, parking that has been plowed. They tick the places on the announcement or the date, and a pin is there for as long as it shows ([news.md](news.md#on-the-map)).

## Who sees what

The map as a whole has an `audience`, and so does every layer:

| Audience | Who | Where |
| --- | --- | --- |
| `everyone` | Anyone who can open the site. If there's no sign-in in front of it, that is anyone on the internet | `/map` |
| `residents` | People signed in and linked to a home (needs `community.signIn`) | `/map` |
| `board` | Staff whose [role](accounts.md) opens the board's map | `/desk/map` |

Each level sees what the levels before it see. The rules are enforced by the Worker, not by the script in the browser:

- The browser is sent a list of only the layers that person may see.
- Every map file has a public name made from a hash of its content, and the Worker checks each request for one. A file is as open as the most open layer that uses it, and never more open than the map.
- The home page, the header and "Your home" link to the map only when the person could open it.
- The build refuses a layer whose private values sit in a file that a more open layer also uses. Put those values in a `facts` file instead (below). Shapes can be shared; `facts`, `mask` and `near` files, and `grid` pictures, can't.

**House numbers and street names are part of the area**, so everyone who can open the map can read them. The build refuses an `addresses` or `streets` layer that is stricter than the map. To keep names from people, leave them out of the area.

Three things inside the shared files can still be kept to fewer people, and the build moves them to files of their own:

- **A tree list**, with an `audience` on the list in `trees.lists`: what it calls each tree, and any notes. A layer that shows the list can't be more open than the list. Without an `audience` a list is as open as the map, and then the build refuses a stricter layer for it.
- **What the board wants on a small structure's card**, such as its cost or the year it should be replaced: put it in the thing's `board`, as `{ "rows": [...], "detail": "..." }`.
- **A line in `trust`**, written as `{ "text": "...", "audience": "board" }` instead of plain text.

`credits`, `lead`, `buildingNotes` and each area's names go to everyone who can open the map, so read them once more before opening one that was the board's.

Don't put records about people in map files. Names, balances, requests and votes belong in the database.

## What staff add

The desk's map (`/desk/map`) is also a place to keep notes. Anything added there is saved in the database, not in the pack, so it needs the `DB` binding and migration `0007_map.sql`:

- **Pins.** "Add a pin", then tap the spot, or use the middle of the picture (with a keyboard: the arrow keys move the map under the mark, and Enter picks). A pin is a problem, a proposal, a box, valve or meter, or a note, with a name and a longer text. Anyone on the staff list can change, move or remove one, and put a removed one back right away.
- **The condition of a fence section.** Pick a fence, then "Set the condition". It works for a `band` layer with `flags`, and the choices are the layer's own `colors`. The newest condition counts over what the pack's files say, and the older ones stay in the database.
- **Where a request is.** Someone who sends a request can mark the spot on a photo, on the general form or on one that asks for it ([forms.md](forms.md#marking-a-spot-on-a-photo)), and it's on the map right away. Staff can place the others, or move one, from the map itself or from the request's own page. That page also works without the 3D picture: choose an address, or use the location of a photo that came with the request. A closed request leaves the map.

Only staff ever see any of it, whatever the map's `audience` is. `/map` has no way to ask for it, and the person who sent a request is not shown where staff placed it, only the pin they put on the photo themselves. The cards say who added each thing and when, and every change goes in the audit log. If two people change the same thing, the second is told instead of overwriting the first. A sign-in that is read-only can look but not add.

With a [`property.json`](property.md) in the pack, a home's card here also links to the county's own pages about it. Those links are only on the desk's map and its list.

Links open the map at one thing: `/desk/map?pin=3`, `?request=M-0003`, `?section=F5`, and `?place=M-0003` to choose a request's spot.

The database keeps longitude and latitude, so pins and requests stay put when the map is redrawn. Conditions are kept by the section's `id`, so **keep each fence section's `id` the same** when you update the map, and give a new section a new one.

Something the community has decided on, or wants residents to see, belongs in a layer in the pack. Pins are for the work in between.

## The plain list

`/map/list` and `/desk/map/list` say everything on the map in words, under the same rules: each layer's items with what their cards say, and under each area its homes, small structures and trees. The build writes the list from the same files, so it can't fall behind. The desk's list starts with what staff added. It is for anyone who can't use a 3D picture, or would rather read.

## Turning it on

Map files are [static assets](https://developers.cloudflare.com/workers/static-assets/), beside the pack's pictures. The Worker has to answer for them, so the `assets` block in `wrangler.jsonc` needs all three lines (with the path from that file):

```jsonc
"assets": {
  "directory": "./src/generated/public",
  "binding": "ASSETS",
  "run_worker_first": ["/map/*", "/desk/*", "!/map/viewer/*"]
}
```

Without `binding` the map page says it isn't turned on. Without `run_worker_first` Cloudflare would hand out map files by name with no check, so don't leave it out.

`npm run pack` checks the folder, copies the files, and bundles the viewer. Each file can be up to 10 MB, but phones have to load them; aim for 10 MB or less in all.

The map page's Content Security Policy allows the site's own script and requests to the site itself, and nothing else. A form where people can mark a spot has the same script rule, and only those pages may ask the browser where it is. The board room pages that read a PDF run a script too. No other page does, apart from Cloudflare's Turnstile check when it's turned on.

## map/map.json

`packs/demo/map/map.json` is a complete example, and the types in `src/map.ts` list every field.

| Field | What it holds |
| --- | --- |
| `version` | `1` |
| `title`, `lead` | The heading, and a sentence under the map about how it was made |
| `audience` | Who may open the map |
| `areas` | One entry per separate piece of land (below). Two or more get a switch at the top |
| `layers` | In the order they are listed, under their `group` headings (below) |
| `trees` | Where the trees come from, and tree lists to color them by |
| `buildingNotes` | Sentences for a home's card, by the `note` in the buildings file |
| `planned` | Layers there is room for later, what each needs, and who may see that line |
| `trust` | What the map gets wrong or can't show. Be plain about it. A line can have an `audience` |
| `credits` | Credit for the data and photos. Many public sources require it |
| `flat` | Photos for marking a spot on a form (below) |

### Areas

Positions are in meters, `x` east and `y` north of the area's southwest corner. `origin` is a longitude and latitude, and `toLocal` turns degrees from there into meters: `x = a·dlon + b·dlat + c`, one row each for x and y. GeoJSON layers use ordinary longitude and latitude.

`size` is the width and height in meters, `grid` the number of terrain points each way (one per meter, so one more than the size). `outline` is the community's edge. `addresses` are the homes in the finder, with a label position and height; `ranges` are the labels shown from far away, one per building. `streets` are names painted on the ground, turned by `turn` degrees. `places` are small structures, and trees with a `title`, to offer in the finder; `name` matches the title, a tree's `x` and `y` match the tree, and `from` is the side to look from. `sun` is where the sun stood when the ground picture was taken, so the shading matches its shadows.

`around` draws a plain setting outside the edge: a street, a neighbor's lot in gray, simple gray buildings. It helps people get their bearings, and makes clear what isn't the association's.

Each area names these `files`:

| File | What it is |
| --- | --- |
| `terrain` | `{ "d": [...] }`: ground height at each grid point in centimeters, row by row from the southwest corner, each number the change from the one before |
| `ground` | A picture of the ground from straight above, covering the whole area (north up) |
| `roofs` | One picture holding every roof, which the buildings' `uv` numbers point into |
| `buildings` | A list of buildings (below) |
| `trees` | A list of trees: `x`, `y`, height `h`, crown radius `r`, lowest branches `lo`, shape `pt` (under 0.3 is drawn as a conifer when no list names the tree), color `c`, and `names` by tree list. A tree people know by name can have a `title`, and one that isn't green a `leaf` color, drawn as given (other crowns are kept to greens) |
| `things` | Optional small structures, such as a mail shelter, made of bars (`beams`) and flat `sheets` in centimeters. `rows` and `detail` fill the card, and `board` holds what only the board reads there. One with the title and the spot of a place shares its card |

A building has its `addresses`, `paint` group, `height`, `body` and `trim` colors, and a `mesh` of triangles in centimeters: corners `v`, picture positions `uv` in 8192nds, a direction `n` per triangle in hundredths, and a `kind` per triangle (0 roof, 1 wall, 2 trim, 4 metal roof). It can also have drawn walls: `walls` are strips along the ground with a surface (metal, siding, stone), `parts` are doors, windows and rails placed on them, `boxes` are light boxes on the roof, and `tones` are the ten colors they use, numbered 0 to 9. A building with `walls` needs all ten. `scripts/demo-map.ts` builds simple gable houses with all of these in about a hundred lines, and says what each number is.

### Photos for marking a spot

People can mark a spot on a photo from above when they send a request ([forms.md](forms.md#marking-a-spot-on-a-photo)). `flat` holds those photos, by area `id`, and the `credit` shown under them:

```json
"flat": {
  "areas": { "commons": { "file": "flat.png", "from": [0, 0], "to": [160, 120] } },
  "credit": "Photo: Example County, 2024"
}
```

`from` and `to` are the southwest and northeast corners of what the photo shows, in the area's meters, so it can be cut closer than the area. North is up. The page darkens what is outside the area's `outline` and writes the `streets` on it. Use a photo that shows the roofs, which the `ground` picture may leave out. Six pixels per meter is sharp enough to tap a sprinkler, and the file can be up to 1.5 MB.

**These photos are public**, like the pack's other pictures, whatever the map's `audience` is. The request form shows them to anyone who can open it.

### Layers

Every layer has an `id`, `group`, `name`, `kind` and `audience`. `on` turns it on at the start. `source`, `asOf` (a date) and `note` appear under its name: say where the information came from and how old it is.

| Kind | What it draws | Needs |
| --- | --- | --- |
| `addresses`, `streets` | House numbers and street names from the area | |
| `shapes` | Flat color on the ground: walks, snow routes, land, flood zones | `data`; `color`, or `by` and `colors`; optional `mask` pictures, `edge` (an outline) and `homes` (below) |
| `points` | Pins, numbered by `n`, such as the items of a bid | `data`, `color` |
| `path` | A line in the air at height `z` | `data`, `by`, `colors`; `rows` for the card on each line |
| `grid` | A value for each square meter, such as hours of sun | `data`: one gray picture per area (white is no value); `scale`, `ramp`, `legend` |
| `fence` | Fences, walls and gates, built in 3D | `data`; each has `k`: `rail3`, `rail2`, `rail2w`, `picket`, `privacy`, `vinyl`, `gate` or `wall` |
| `band` | A strip of color along each fence, by `by` | `data`, `by`, `colors`; `flags` with `quiet` and `fine` puts a pin on problems |
| `grass` | Clumps of ornamental grass | `data` with MultiPoint shapes, `by`, `colors` |
| `trees` | Colors the trees | `mode`: `list` (one list), `compare` (where two lists disagree) or `close` (branches near a building) |
| `show-trees` | A switch for hiding the trees | |

`data` is the name of a GeoJSON file. A feature's `title`, `what`, `detail`, `status`, `cost` and similar properties fill its card. A feature with no shape is listed as not placed yet, so nothing from a bid goes missing. The build checks that each shape is one its kind of layer can draw: a `Point` for `points`, a `LineString` for `path`, and lines for `fence` and `band`.

`facts` keeps the private part of a layer in its own file: `{ "F5": { "state": "Needs repair", "note": "..." } }`, joined to the items in `data` by their `id`. That way everyone can see a fence, and only the board sees its condition.

#### Places

`"places": true` on a `points` or `shapes` layer makes each feature somewhere people can look for. It needs a `Point`, or a `Polygon` for something with a size, such as a parking lot; its pin goes on the spot deepest inside. The properties:

| Property | What it is |
| --- | --- |
| `id` | Its name in links: small letters, numbers and hyphens, not starting with `home-`. **Keep it the same** when you redraw the map, because announcements and links use it |
| `title`, `detail` | What the card says |
| `icon` | The picture on the pin: `place`, `parking`, `mail`, `dog`, `garden`, `park`, `pool`, `gate` or `trash` |
| `arrive` | Optional `[longitude, latitude]` that directions lead to, such as the curb by a mail shelter. Without it they lead to the pin |

Map apps know streets better than paths inside a community, so try the directions of each place once on a phone, and set `arrive` where they end in the wrong spot.

`homes` is for shapes that matter to the homes on them, such as flood zones. With `"homes": true`, a home's card says which of the layer's shapes its building stands on while the layer is on, and the plain list says which homes each shape has. It is worked out from the building's outline on the map, so say in the layer's `note` that it isn't a survey.

`/map?layer=flood` (or `/desk/map?layer=flood`) opens the map with that layer on, by its `id`. Name several with commas between them. The board's climate notes can link to it.

On the desk's map, staff can also open a GeoJSON file of their own, such as a contractor's plan. It stays in their browser.

## Flood zones

FEMA's flood map covers most of the US, and it is free to use. With an area in `map/map.json`, this brings in the zones on its land:

```sh
PACK_DIR=../my-settings/pack npm run flood-map
```

It writes `map/flood-zones.json`, cut to your areas, and prints the layer to add to `map.json`. FEMA's server drops connections often, so it tries a few times. Run it again when FEMA puts a new map in force; it says what to change in the layer. The date of the map in force is also on the board's climate page ([climate.md](climate.md)), which checks it daily.

- **The zones are FEMA's. Which homes are in them is worked out here,** from the building shapes on your map. FEMA's own answer for one address is at its [map service](https://msc.fema.gov/portal/search).
- **A FEMA letter can take a building out of a zone** (a letter of map amendment or revision), and the lines don't show it. Look for letters under your community's name at the map service. A `points` layer is a good place for them, with a pin on each building.
- FEMA's lines can be off by several feet, and the map doesn't show drains that back up.

The layer starts with the map's own `audience`. The zones are public, but which homes stand in one is a subject owners will ask about, so decide who sees it first.

## Making a map

What a real map needs, and where communities usually find it:

- **Ground, trees and roof shapes**: many states and counties publish laser scans (lidar) and aerial photos. Check the license and put the credit in `credits`.
- **Building outlines and addresses**: the county, or OpenStreetMap (credit required).
- **Walls**: photos the association took itself.
- **Flood zones**: FEMA, with one command (above).
- **Fences, walks, tree lists, snow routes**: contracts, reserve studies and a walk around.

Don't copy from commercial map apps. Their pictures and 3D models can't be reused.

The scripts that turn those sources into files are different for every place and hold real addresses, so keep them with the settings repo or somewhere else private. After changing the demo, run `node scripts/demo-map.ts` again and commit what it writes.
