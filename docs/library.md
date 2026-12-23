# The document library

`/library` lists a community's public documents and searches them. Every result names its document, page and section. The list and the text come from `library.json` and the files it names ([pack-format.md](pack-format.md#libraryjson)); `scripts/build-library.ts` turns them into SQL for the records database.

The text is a copy for searching. The original controls, and every page links to it.

## Keeping up with Google Drive

A board usually keeps its originals as PDFs in a shared folder, and replaces a file when a document changes. `scripts/sync-library.ts` makes the site follow, for each document whose `source.url` is a Google Drive link and whose `textFrom` is `pdf-text` or `ocr`. The files must be shared with anyone who has the link: the script reads them as any visitor would, with no Google account or key.

```sh
export PACK_DIR=../my-settings/pack
node scripts/sync-library.ts check --work /tmp/library    # what changed? (needs only Node)
node scripts/sync-library.ts apply --work /tmp/library    # make the new text (needs poppler-utils and tesseract-ocr)
```

1. **Check** downloads each original and compares its sha256 with `source.sha256`. A document with no `sha256` yet counts as changed.
2. **Apply** makes the text of each one that changed: from the PDF's own text, or by reading a picture of each page when it is a scan or its own text is scrambled. When only some pages have little or no text of their own, such as a signed page that was scanned in, only those are read as pictures, and the notice lists them. It then looks the text over. A version is held for a person when its text isn't readable, more of its pages are scrambled or nearly empty than in the old version, it shares few words with the old version, it is less than half as long, or its page count changed and `parts` labels its pages.
3. If every original could be read and nothing is held, it writes the new text and `sha256` into the pack. **Otherwise it writes nothing**, so readers keep the last good library.

`apply --accept <id>` uses a version that was held, after a person has read it.

### What a person hears about

`apply` writes `notices.json`, a list of `{ "title", "body" }` for a job to post where people will see it, such as GitHub issues. The title of a notice about a version doesn't change from run to run, so a job can skip the ones it already posted. There is one for each updated document (with the pages that changed), each version that is held, a check that couldn't finish, and each PDF that was added to or taken out of the folder named in `folder`. New files are never added by themselves: someone chooses the title and summary, and decides whether the file is for the public.

Published answers, "Who fixes this?" and forms don't change when a document does. The notice says to check them.

### Running it every day

Run `check` and `apply` on a schedule, then load the library if its hash changed (`scripts/build-library.ts --hash`). Run them before the library step of a deploy too, or a deploy puts back the text that is in the settings repo. Committing the new text and `sha256` now and then keeps those runs quick.

After a run with nothing failed or held, save the time, and the Documents page says when the copies were last compared with the originals:

```sql
INSERT INTO library_meta (key, value) VALUES ('checked', '2027-01-15T13:23:00Z')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value;
```
