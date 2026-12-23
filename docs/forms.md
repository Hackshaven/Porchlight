# Forms

A community pack can describe forms in one file, `forms.json`: an exterior change request, an RSVP, a poll, a sign-up. The app draws each one, checks the answers, and puts them where staff can work with them. No code is needed to add a form.

## Two kinds

**A form that becomes a request** (`"becomes": "request"`) works like `/request`, with its own questions. Sending it makes a numbered request with a private tracking link, a place on the staff desk, files, emails and clocks ([requests.md](requests.md)). When a form has the `kind` "architectural", it takes that choice's place on `/request`, and old links to `/request?kind=architectural` go to the form. A form of kind "maintenance" does the same for repairs: it starts with the emergency note, asks for the place the problem is, and "Report a problem with this" on the "Who fixes this?" page opens it with that part picked.

**A form that collects answers** (`"becomes": "answers"`) keeps every answer together on the desk, with totals and a download for a spreadsheet. `who` says who can fill it in:

| `who` | Who | How many answers |
| --- | --- | --- |
| `anyone` (default) | Anyone with the link | One for each signed-in person, and one for each time someone who isn't signed in sends it |
| `residents` | Signed-in owners and residents linked to a home | One for each home |
| `owners` | Signed-in owners linked to a home | One for each home |
| `staff` | Only staff, on the desk. It has no public page | As many as staff add |

People can change their answer until the form closes. When someone else in the home already answered, the page says so without showing what they said, and a new answer replaces it.

## Templates

A form with `"template": true` is a pattern. Staff start it from `/desk/forms` as often as they like, each time with a title, details, and a last day if there is one. Questions marked `"edit": true` can be reworded each time, with their own options, which is how one poll template serves every poll. A form without `template` is always open.

## The pages

- **`/forms`**: the open forms anyone can fill in.
- **`/forms/<id>`** and **`/forms/<id>/<name>`**: a form, and one started from a template. Printed, the page is a paper form with every question on it: blank to fill in by hand, or with what the person has typed so far.
- **`/me`**: a signed-in person's open forms that still wait for an answer.
- **`/desk/forms`**: start a form, open its answers, close it or open it again. Staff can type in an answer that came on paper or by phone, and remove one. An answer staff add never replaces one that is there, and a form with one answer per home takes none once it's closed. Starting, changing, closing, adding and removing go in the audit log.

## Questions that depend on an answer

`only` shows a question or a whole section when an earlier choice has one of the given answers:

```json
{ "title": "Fence", "only": { "field": "change", "is": ["Fence or gate"] }, "fields": [] }
```

A section can hold only `text`, with an empty `fields`, to say something that matters for one answer: who looks after that kind of home, or whom to call when water is coming in.

It works without scripts. Paper and older browsers show every question with a line saying who it's for. An answer to a question that doesn't apply is dropped, and a required one is only required when it applies.

## Polls are not votes

An owners form ties each answer to a home, and staff can see who said what. That suits a straw poll. It doesn't suit a vote that has to be secret, or one with rules about notice, quorum, proxies or who counts. Many states and bylaws have such rules, so check yours before using a form for anything binding. The demo's "Owner vote results" form shows another way: hold the vote as the documents say, then have staff record the totals, without how anyone voted.

## forms.json

```json
{
  "forms": [
    {
      "id": "rsvp",
      "title": "RSVP",
      "summary": "Tell us who's coming.",
      "becomes": "answers",
      "template": true,
      "about": { "name": "required", "email": "optional" },
      "sections": [
        {
          "fields": [
            { "id": "coming", "type": "choice", "label": "Will you be there?", "required": true, "options": ["Yes", "Maybe", "No, sorry"] },
            { "id": "adults", "type": "number", "label": "How many adults?", "max": 20, "only": { "field": "coming", "is": ["Yes", "Maybe"] } }
          ]
        }
      ]
    }
  ]
}
```

A form:

- `id`: the last part of its address. Lowercase letters, digits and dashes. Keep it once people have used the form.
- `title`, `summary`, and optional `note` (shown first), `thanks` (shown after) and `button`.
- `kind` and `subject` (requests only): the kind of request, and the question whose answer finishes its title, such as "Exterior change request: Paint".
- `about`: whether to ask for `name`, `place`, `email` and `phone`, each `required` or `optional`. Leave out what you don't need.
- `replaces`: ids of library documents this form stands in for, such as the old paper form. Their pages then say "You can fill this in online".
- `sections`: each with `fields`, and optional `title`, `text` and `only`.

A field has an `id`, a `type`, a `label`, and optional `hint`, `required`, `max`, `only` and `edit`. The types:

| `type` | What people see |
| --- | --- |
| `text`, `paragraph` | One line, or a box. `max` is the most characters |
| `number` | A whole number from 0 to `max` |
| `date` | A day |
| `choice`, `choices` | Pick one, or any number, from `options` |
| `agree` | A box to tick beside a statement |
| `files` | Photos and PDFs (requests only, one per form; needs the `FILES` bucket) |
| `part` | A list of the parts in `maintenance.json` (requests only, one per form). The desk shows the part with a link to who looks after it |
| `urgency` | Routine, soon or urgent (requests only, one per form). It becomes the request's urgency, which the desk list and the manager's email show. Without it, requests are routine |
| `spot` | A photo of the neighborhood from above, to put a pin on (requests only, one per form, never required; needs [`flat` photos](map.md#photos-for-marking-a-spot)). The pin goes on the board's map |

`note`, `text`, `label`, `hint` and `thanks` can hold links like `[paint colors](/paint)`. `npm run pack` checks all of it and says what to fix.

## Marking a spot on a photo

The general form at `/request` offers this by itself, under the address, when the pack has photos for it ([map.md](map.md#photos-for-marking-a-spot)). One of your own forms offers it when it has a `spot` question.

It shows a flat photo from above, one for each area that has one. People tap the place, or press **Use my location** and the browser asks before it shares where the phone is. The first tap from far away also moves in closer, so a second tap can be exact. With a keyboard, the arrow keys put a pin in the middle and move it, and plus and minus zoom.

- The photo isn't loaded until someone opens it.
- What is sent is the pin alone. The phone's location stays in the browser unless the person presses the button and leaves the pin there.
- The request's page shows a close-up with the pin, to the sender and to staff. Staff also see the closest address, and the request is on their map right away ([map.md](map.md#what-staff-add)), where they can move it.
- The question needs a script, so it stays hidden where scripts are off, and paper leaves it out. Keep a question that asks for the place in words.
- Everyone who can open a form with it sees the photo and the street names on it, even when the 3D map is only for the board. House numbers aren't shown.

## Privacy

`forms.json` holds questions, never answers. Answers live only in the database (`migrations/0011_forms.sql`), and only staff see who sent each one. Ask for as little as you need: an RSVP rarely needs a phone number. Forms use the same guards as requests: the trap field, the same-site check, `FORM_LIMIT` and Turnstile when they are set up. In downloads, cells that a spreadsheet would run as a formula are made plain text.
