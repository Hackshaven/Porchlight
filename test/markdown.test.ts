import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksOf, inline, linesOf, renderMarkdown } from '../src/markdown.ts';

test('pack text cannot inject HTML', () => {
  assert.equal(inline('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  const { html } = renderMarkdown('# Hi <b>there</b>\n\n<script>alert(1)</script>');
  assert.doesNotMatch(html, /<script>|<b>/);
});

test('only safe link targets survive', () => {
  assert.match(inline('[ok](https://example.org)'), /href="https:\/\/example.org"/);
  assert.equal(inline('[bad](javascript:void0)'), 'bad');
});

test('level-2 headings split sections and tables render', () => {
  const { sections, html } = renderMarkdown('## One\n\nAlpha\n\n## Two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
  assert.deepEqual(sections.map((s) => s.title), ['One', 'Two']);
  assert.match(html, /<th scope="col">A<\/th>/);
  assert.match(sections[1].html, /<td>2<\/td>/);
});

test('every line is read, whatever is in it', () => {
  // Some programs put this character where a line breaks. A text that reads as nothing would never end.
  assert.match(renderMarkdown('# One\u2028two\n\nThree').html, /^<h1[^>]*>One\u2028two<\/h1>\s*<p>Three<\/p>$/);
  const odd = ['# ', '- ', '7. ', '99999999999999999999. ', '| ', '\\', '\u2028', '\u2029', '\v', '\ufeff', '\u00a0', 'a', ' ', '\n'];
  for (const a of odd) for (const b of odd) for (const c of odd) for (const message of [false, true]) {
    const lines = linesOf(a + b + c);
    const read = new Set(blocksOf(lines, message).flatMap((x) => lines.slice(x.from, x.to).map((_, i) => x.from + i)));
    lines.forEach((l, i) => assert.ok(read.has(i) || !l.trim() || /^\s*\|/.test(l), JSON.stringify([a + b + c, message])));
  }
});
