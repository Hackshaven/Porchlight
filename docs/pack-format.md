# Community pack format

A community pack is a folder of plain files. `scripts/build-pack.ts` validates it and bundles it into the Worker. `packs/demo/` is a complete example.

| File | Required | What it holds |
| --- | --- | --- |
| `community.json` | yes | Name, place, home types, contacts, clocks, disclaimer, custom pages |
| `theme.json` | yes | Colors and fonts |
| `maintenance.json` | no | Who looks after each part of a home, per home type (drives "Who fixes this?") |
| `paint.json` | no | Approved colors and the color for each part of each building group |
| `timeline.json` | no | History entries for the timeline block |
| `faq.md` | no | Questions and answers in Markdown; each `##` heading is a searchable section |
| `pages/*.md` | no | Custom pages listed in `community.json` |

## community.json

```json
{
  "id": "maple-commons",
  "name": "Maple Commons Owners Association",
  "shortName": "Maple Commons",
  "place": "Example City, Colorado",
  "lawPack": "us-co",
  "homeTypes": [{ "id": "rowhome", "label": "Rowhome" }],
  "contacts": {
    "manager": { "name": "…", "org": "…", "email": "…", "phone": "…", "note": "…" },
    "portal": { "name": "Owner portal", "url": "https://…", "note": "…" },
    "emergency": "What to do after calling 911."
  },
  "clocks": { "architecturalDecisionDays": 45 },
  "disclaimer": "An informal guide. The governing documents and state law control.",
  "pages": [{ "slug": "our-story", "title": "Our story", "file": "pages/our-story.md" }]
}
```

`lawPack` names a folder under `packs/law/`, which supplies legal clocks such as records-request deadlines.

## theme.json

Ten colors as `#rrggbb` (`brand`, `onBrand`, `surface`, `raised`, `ink`, `inkMuted`, `accent`, `line`, `tint`, `warmTint`) and two font stacks (`display`, `body`). `googleFontsCss` may point at a `https://fonts.googleapis.com/` stylesheet. Check that text colors meet WCAG AA contrast on their backgrounds.

## maintenance.json

```json
{
  "source": "the Design Guidelines maintenance chart",
  "parts": [
    {
      "id": "roof",
      "label": "Roof",
      "byHomeType": {
        "rowhome": {
          "who": "shared",
          "what": "Plain-language answer.",
          "approval": "Does a change need approval?",
          "material": "Optional color or material rule.",
          "source": "Declaration 6.1"
        }
      }
    }
  ]
}
```

`who` is one of `association`, `owner`, `shared` or `ask` (ask the manager). Every home type key must exist in `community.homeTypes`.

## paint.json

`colors` lists `{ "name", "code" }`. Each group has an `id`, optional `label` and `addresses`, and `parts` mapping a part name to a color name from `colors`. A value containing "confirm" is allowed for colors still being checked.

## Pages and blocks

Pages are Markdown. A line holding only `{{timeline}}` inserts the timeline block. More blocks (map, gallery, people, document list) come in later phases. A block a community needs that others don't can live in its settings repo until it is general enough to add here.

## Safety

All pack text is escaped before it reaches the page. Links may only point at `https:`, `mailto:`, `tel:` or the site itself. Pages run with a Content Security Policy that allows no scripts.
