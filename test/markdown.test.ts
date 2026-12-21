import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inline, renderMarkdown } from '../src/markdown.ts';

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
