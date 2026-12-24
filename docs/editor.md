# The editor

Staff boxes that take formatted text have an editor with buttons, so nobody has to know the marks the text is kept with. The words look much as they will on the page, and people can type, press a button, or paste from a document or an email.

| Where | What it has |
| --- | --- |
| **Questions and answers** (`/desk/answers/<address>`) | Bold, italic, links, headings, bullets, numbers and tables. The sources box has links. |
| **Minutes** (the whole text, and minutes written by hand) | A button for what each line is: a topic, a point, a decision, a task or plain text. |
| **Packet summaries** | The same for a topic, a point, something to decide or plain text. |
| **Replies and internal notes** on a request (`/desk/r/<id>`) | Bold, italic, links, bullets and numbers. |

- **Edit as plain text** under the box switches to the marks and back. Someone who knows them can also type them in the editor: `**bold**`, `- ` for a list and `# ` for a heading turn into what they stand for.
- **A note to check** in the minutes or a summary is one solid thing. Click it for a button that takes it out. It can't be cut in half by accident, and the count of what's left to check stays right.
- **Pasting** from a document or an email keeps headings, lists, tables, links, bold and italic. Colors, fonts and pictures don't come along.
- **Links** go to `https://` addresses, email addresses, phone numbers and pages on the site. Anything else gets a message that says so.
- **On a phone** the buttons stay at the top of the screen while the text scrolls.

Forms that residents fill in have plain boxes: they work without a script, and what people write there is shown the way they typed it.

A reply looks the same on the sender's page and in the email about it. The email also has a plain-text part, with each link's address after its words. In a reply or a note, each line stays a line and numbers stay as they were typed. Replies from before the editor are read the same way.

## What is saved

The text is kept as it always was: Markdown for answers and replies, and one mark at the start of each line for minutes and summaries ([answers.md](answers.md#the-file), [minutes.md](minutes.md#how-theyre-written)). There is no second copy and nothing to convert, so exports, search and the AI drafts work the same.

The box from the page stays in the form, out of sight, and always holds the text that will be saved. Each paragraph, list or line that nobody touched is written back character for character. Opening a text and saving it changes nothing, and the history shows only what someone changed.

The editor reads text with the same code as the pages (`src/markdown.ts`), so what it shows is what readers get. If a typed character would count as a mark, such as the stars in 5\*3\*2, it's saved with a backslash in front, and the pages show it as typed.

Without a script, or if the editor can't start, the plain box is there with its hints, and everything can still be done.

## For developers

| File | What it does |
| --- | --- |
| `editor/text.ts` | Reads each kind of text into a document and writes it back. No browser needed, so the tests cover it. |
| `editor/main.js` | The buttons, keys, pasting and the panel for links, notes and tables |
| `editor/editor.css` | How it looks, with the community's own colors |

It's built on [ProseMirror](https://prosemirror.net/). `npm run pack` bundles it into the site's own files as `/editor/editor-<hash>.js`, about 90 KB over the wire and cached for good. Nothing comes from another site.

To give a box the editor, add `data-editor` to its `<textarea>` with the kind of text: `article`, `message`, `links`, `minutes` or `summary`. Give the box a label and an `id`. Hints that explain the marks go beside it with `data-plain`, and hints for the buttons with `data-visual hidden`; the editor shows the right ones. A staff page with such a box gets the script and a content security policy that allows the site's own scripts (`staffHtml` in `src/index.ts`). Every other page keeps the policy it had.
