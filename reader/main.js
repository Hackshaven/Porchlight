// Reads the PDFs someone chooses on the "Add a report" and "Summarize the packet" pages, in their own
// browser, and puts the text in the page's text box. Pages about owners are dropped here, so they
// never leave the computer; the Worker checks again. Without this script the page still works: the
// text box takes pasted text.

import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/build/pdf.min.mjs';
import { joinPages, pageLines, sortPages } from '../src/report-text.ts';

const box = document.getElementById('reader');
const status = document.getElementById('reader-status');
const text = document.getElementById('r-text');

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One PDF's pages as text. */
async function readPdf(file, name, onPage) {
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      onPage(n, pdf.numPages);
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const pieces = items
        .filter((i) => i.str)
        .map((i) => ({ text: i.str, x: i.transform[4], y: i.transform[5], width: i.width, height: i.height || Math.abs(i.transform[3]) }));
      pages.push({ page: n, ...(name ? { doc: name } : {}), text: pageLines(pieces) });
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** What was kept and what wasn't, in words. */
function report(kept, left, failed) {
  const by = (why) => left.filter((l) => l.why === why).length;
  const one = (why) => by(why) === 1;
  const parts = kept.length || left.length ? [`Read ${count(kept.length, 'page')}.`] : [];
  if (by('private')) parts.push(`Left out ${count(by('private'), 'page')} with owners' or bank details. ${one('private') ? 'It stays' : 'They stay'} on your computer.`);
  if (by('not needed')) parts.push(`Left out ${count(by('not needed'), 'page')} that ${one('not needed') ? "isn't" : "aren't"} needed.`);
  if (by('empty')) parts.push(`${count(by('empty'), 'page')} ${one('empty') ? 'has' : 'have'} no text to read, so ${one('empty') ? "it's" : "they're"} probably a scan or a picture.`);
  return [...parts, ...failed].join(' ');
}

async function read(files, as, many) {
  const all = [];
  const failed = [];
  for (const file of files) {
    const name = many ? file.name.replace(/\.pdf$/i, '').replace(/[\n=,]+/g, ' ').trim() : '';
    try {
      all.push(...(await readPdf(file, name, (n, of) => (status.textContent = `Reading ${file.name}, page ${n} of ${of}…`))));
    } catch (err) {
      failed.push(err?.name === 'PasswordException' ? `${file.name} has a password, so it wasn't read.` : `${file.name} couldn't be read as a PDF.`);
    }
  }
  const { kept, left } = sortPages(all, as);
  text.value = joinPages(kept);
  status.textContent = report(kept, left, failed);
}

if (box && status && text) {
  GlobalWorkerOptions.workerSrc = box.dataset.worker;
  const many = 'many' in box.dataset;
  const label = document.createElement('label');
  label.htmlFor = 'reader-file';
  label.textContent = many ? "The packet's PDF files" : "The report's PDF file";
  // It has no name, so the file itself is never sent with the form.
  const input = document.createElement('input');
  input.type = 'file';
  input.id = 'reader-file';
  input.accept = 'application/pdf,.pdf';
  input.multiple = many;
  const button = box.closest('form')?.querySelector('button[type=submit]');
  input.addEventListener('change', async () => {
    if (!input.files.length) return;
    if (button) button.disabled = true;
    try {
      await read([...input.files], box.dataset.as, many);
    } finally {
      if (button) button.disabled = false;
    }
  });
  box.append(label, input);
}
