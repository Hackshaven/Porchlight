import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlText } from '../src/intake-email.ts';
import { emailHtml, formatOf, pageHtml, safeHref } from '../src/mail-format.ts';
import { addressed, ownWords } from '../src/mail-words.ts';

/** What goes out for an email that has both versions, the way the site takes one in. */
const out = (html: string, text: string, answer = false) => formatOf(html, addressed(answer ? ownWords(text) : text).text, 'out');
/** Formatting with nothing in it but what the site writes. */
const flat = (kept: string | null) => (kept ?? 'null').replace(/\n/g, '');

test('an email from Gmail keeps its bold, lists, links and tables, and loses its colors', () => {
  const html = `<div dir="ltr"><div>To: <a href="mailto:jane@example.org" target="_blank">jane@example.org</a></div><div><br></div><div>Hello Jane,</div><div><br></div>
<div><b><font size="4">What comes first</font></b></div><div><ul><li><b>Gate post</b>: see <a href="https://www.google.com/url?q=https%3A%2F%2Fbids.example.org%2Fgate%3Fa%3D1%26b%3D2&amp;source=gmail&amp;usg=x">the bid</a></li><li><span style="color:rgb(255,0,0);font-family:Georgia">Meter boxes</span></li></ul><ol><li>Call</li><li>Write</li></ol></div>
<table border="1"><tbody><tr><td>Pump</td><td>$2,400</td></tr><tr><td>Wiring</td><td>$300</td></tr></tbody></table><div>Thanks <img data-emoji="👍" alt="👍" src="cid:x"></div></div>`;
  const text = `To: jane@example.org

Hello Jane,

*What comes first*

   - *Gate post*: see the bid
   <https://bids.example.org/gate?a=1&b=2>
   - Meter boxes

   1. Call
   2. Write

Pump $2,400
Wiring $300
Thanks 👍`;
  const kept = out(html, text)!;
  assert.equal(flat(kept), '<div>Hello Jane,</div><div><br></div><div><b><big>What comes first</big></b></div><ul><li><b>Gate post</b>: see <a href="https://bids.example.org/gate?a=1&amp;b=2">the bid</a></li><li>Meter boxes</li></ul><ol><li>Call</li><li>Write</li></ol><table><tr><td>Pump</td><td>$2,400</td></tr><tr><td>Wiring</td><td>$300</td></tr></table><div>Thanks 👍</div>');
  assert.match(emailHtml(kept), /<span style="font-size:1\.25em">What comes first<\/span>/);
  assert.match(emailHtml(kept), /<td style="border:1px solid #bbb[^"]*">Pump<\/td>/);
  assert.match(pageHtml(kept, true), /<a href="https:\/\/bids\.example\.org\/gate\?a=1&amp;b=2" rel="nofollow noopener noreferrer">the bid<\/a> \(bids\.example\.org\)/);
});

test('an answer keeps its formatting, and what the mail app put under it stays behind', () => {
  const foot = 'Board mail · secretary@example.org · from Jane Smith (jane@example.org)';
  const gmail = `<div dir="ltr">Yes, on <b>Monday</b>.</div><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">On Tue, Jan 5, 2027 at 6:30 PM Jane Smith via Secretary &lt;<a href="mailto:secretary@example.org">secretary@example.org</a>&gt; wrote:<br></div><blockquote class="gmail_quote"><div>Can the board look at the gate?</div><div>${foot}</div></blockquote></div>`;
  const words = `On Tue, Jan 5, 2027 at 6:30 PM Jane Smith via Secretary <secretary@example.org>\nwrote:\n\n> Can the board look at the gate?\n> ${foot}`;
  assert.equal(out(gmail, `Yes, on *Monday*.\n\n${words}`, true), '<div>Yes, on <b>Monday</b>.</div>');

  const apple = `<html><head><meta http-equiv="content-type" content="text/html; charset=utf-8"></head><body style="overflow-wrap: break-word;">Yes, on <i>Monday</i>!<div><br></div><div>Robin<br><div><br><blockquote type="cite"><div>On Jan 5, 2027, at 6:30 PM, Jane Smith via Secretary &lt;secretary@example.org&gt; wrote:</div><br class="Apple-interchange-newline"><div>Can the board look at the gate?</div></blockquote></div></div></body></html>`;
  assert.equal(flat(out(apple, 'Yes, on Monday!\n\nRobin\n\n> On Jan 5, 2027, at 6:30 PM, Jane Smith via Secretary <secretary@example.org> wrote:\n> \n> Can the board look at the gate?', true)), '<div>Yes, on <i>Monday</i>!</div><div><br></div><div>Robin</div>');

  const outlook = `<html xmlns:o="urn:x"><head><style><!-- p.MsoNormal {margin:0in;} --></style></head><body lang=EN-US link="#0563C1"><div class=WordSection1><p class=MsoNormal><b>Two things</b>:<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoListParagraph style='margin-left:.5in;text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>The gate<o:p></o:p></p><p class=MsoNormal>Robin<o:p></o:p></p>
<div style='border:none;border-top:solid #E1E1E1 1.0pt;padding:3.0pt 0in 0in 0in'><p class=MsoNormal><b>From:</b> Jane Smith via Secretary &lt;secretary@example.org&gt; <br><b>Sent:</b> Tuesday, January 5, 2027 6:30 PM<br><b>Subject:</b> The side gate</p></div><p class=MsoNormal>Can the board look at the gate?</p></div></body></html>`;
  const kept = out(outlook, 'Two things:\n\n\n  *   The gate\n\nRobin\n\nFrom: Jane Smith via Secretary <secretary@example.org>\nSent: Tuesday, January 5, 2027 6:30 PM\nSubject: The side gate\n\nCan the board look at the gate?', true);
  assert.match(flat(kept), /^<div><b>Two things<\/b>:<\/div><div><br><\/div><div>·\s+The gate<\/div><div>Robin<\/div>$/);
});

test("nothing goes out with formatting unless its words are the ones in the email's plain version", () => {
  assert.equal(out('<p>Yes, on <b>Monday</b>.</p><p>And my own address</p>', 'Yes, on Monday.'), '<p>Yes, on <b>Monday</b>.</p>', 'what comes after them is dropped');
  assert.equal(out('<p>Yes, on <b>Tuesday</b>.</p>', 'Yes, on Monday.'), '');
  assert.equal(out('<p>Private.</p><p>Yes, on <b>Monday</b>.</p>', 'Yes, on Monday.'), '');
  assert.equal(out('<p>Yes, <b>on</b></p>', 'Yes, on Monday.'), '', 'half of it is not enough');
  assert.equal(out('<p>Yes, on<span style="display:none">ly not</span> <b>Monday</b>.</p>', 'Yes, on Monday.'), '<p>Yes, on <b>Monday</b>.</p>', 'hidden words never count');
  assert.equal(out('<b>Hi</b>', ''), null);
  // Answers between the lines of a message keep that message, without the site's own lines. Only the words can do that.
  const between = 'On Tue, Jan 5, 2027 Jane wrote:\n> Can you?\nYes.\n> Board mail · secretary@example.org\n';
  assert.equal(out('<div>On Tue, Jan 5, 2027 Jane wrote:</div><blockquote>Can you?</blockquote><div><b>Yes.</b></div><blockquote>Board mail · secretary@example.org</blockquote>', between, true), '<div>On Tue, Jan 5, 2027 Jane wrote:</div>\n<blockquote><div>Can you?</div></blockquote>\n<div><b>Yes.</b></div>');
});

test('signs that change what is said have to be the same in both versions, and so do the words in brackets', () => {
  const differs = (html: string, text: string) => assert.equal(out(html, text), '', text);
  differs('<b>Balance: $10.</b>', 'Balance: -$10.');
  differs('<b>Balance: $10.</b>', 'Balance: - $10.');
  differs('<b>Balance: $10.</b>', 'Balance: − $10.');
  differs('<b>Balance: $10.</b>', 'Balance: ($10).');
  differs('<b>Homes with > 10 trees</b>', 'Homes with < 10 trees');
  differs('<b>Balance: $50</b>', 'Balance: $.50');
  differs('<b>Balance: €10</b>', 'Balance: $10');
  differs('<b>We go up 5</b>', 'We go up 5%');
  differs('<b>We approve it.</b>', 'We approve it?');
  differs('<b>Approve.</b>', 'Approve [only if insured].');
  differs('<b>Approve.</b>', 'Approve <only if insured>.');
  differs('<b>Approve.</b> <img src="https://example.org/a.png" alt="Our logo">', 'Approve [only if insured].');
  differs('<b>Read this</b>', 'Read this https://example.org/a');
  differs('<p><b>Read this</b></p><p><a href="https://example.org/a">Other</a></p>', 'Read this https://example.org/a');
  differs('<b>Read this</b> <img src="https://example.org/a">', 'Read this https://example.org/a');
  differs('<div>To: <a href="mailto:pat@example.org">pat@example.org</a></div><div><b>Ask Pat</b></div>', 'Ask Pat <pat@example.org>');
  differs('<b>Read this</b> <a href="file:///a">here</a>', 'Read this here <file:///a>');
  differs('<b>Approve</b>', '10. Approve');
  // A mail app's own signs for bold, a point, a line and a quote aren't the writer's.
  assert.equal(out('<ul><li><b>$10</b></li><li>−10°</li></ul><hr><p>Yes</p>', ' - *$10*\n - -10°\n------------------------------\n\nYes'), '<ul><li><b>$10</b></li><li>−10°</li></ul>\n<hr>\n<p>Yes</p>');
  assert.equal(out('<p><b>Hi</b> <img src="cid:logo@1" alt="Our\nlogo"></p><p><a href="mailto:pat@example.org">Pat</a></p>', 'Hi [image: Our logo] [cid:logo@1] [Our logo]\n\nPat <pat@example.org>'), '<p><b>Hi</b></p>\n<p><a href="mailto:pat@example.org">Pat</a></p>');
});

test('an email without formatting stays words, and an address that shows as itself is no formatting', () => {
  assert.equal(out('<div dir="ltr">Hello,<div><br></div><div>See <a href="https://example.org/a">https://example.org/a</a> or <a href="mailto:jane@example.org">jane@example.org</a>.</div></div>', 'Hello,\n\nSee https://example.org/a or jane@example.org.'), null);
  assert.equal(formatOf(undefined, 'Hello', 'in'), null);
  assert.equal(formatOf('<img src="https://example.org/look.gif"><style>b{}</style>', '', 'in'), null);
  assert.equal(formatOf(`<b>${'word '.repeat(110_000)}</b>`, 'word', 'in'), '', 'too long to read');
});

test('what came in is shown whole when its two versions differ', () => {
  assert.equal(formatOf('<h1>Your bill</h1><p>It is <b>$20</b>.</p>', 'Your mail app cannot show this email.', 'in'), '<h1>Your bill</h1>\n<p>It is <b>$20</b>.</p>');
  const forwarded = '<div>---------- Forwarded message ---------</div><div>From: <b>Jane</b></div>';
  assert.equal(formatOf(forwarded, '', 'in'), forwarded.replace('</div><div>', '</div>\n<div>'));
});

test("none of an email's own markup gets through, whatever it is", () => {
  const nasty = [
    '<script>alert(1)</script><style>b{}</style><title>x</title><textarea><b>x</b></textarea>', '<b onclick="alert(1)" style="background:url(https://example.org/x)">Hi</b>',
    '<a href="javascript:alert(1)">one</a> <a href=" java\nscript:alert(1)">two</a> <a href="data:text/html,x">three</a> <a href="//example.org">four</a> <a href="https://exa mple.org/">five</a>',
    '<img src=x onerror=alert(1)><svg onload=alert(1)><b>x</b></svg><iframe src="https://example.org"></iframe><object><b>x</b></object><math><mi>x</mi></math>',
    '<b>&lt;script&gt;alert(2)&lt;/script&gt;</b> &#60;img src=x&#62; <<b>a</b>> <b <i>x</i>', '<form action="https://example.org"><input name=a><button>Go</button></form>', '<!-- <b>x</b> --><!doctype x><?php x ?><b title="</b><script>">q</b>',
    '<table><tr><td><b>1</b><td>2</table></td></tr></div></div>', '"><b>\'`</b><a href="https://example.org/&quot;onmouseover=&quot;x">z</a>',
  ].join('\n');
  const kept = formatOf(nasty, '', 'in')!;
  for (const html of [kept, emailHtml(kept), pageHtml(kept, true), pageHtml(kept, false)]) {
    for (const [tag, name, attrs] of html.matchAll(/<\/?([a-z0-9]*)([^>]*)>/g)) {
      assert.match(name, /^(?:div|p|h[1-6]|b|i|u|s|big|span|br|hr|ul|ol|li|a|table|tr|td|th|blockquote)$/, tag);
      assert.match(attrs, /^(?: (?:href="(?:https?:\/\/|mailto:|tel:)[^"<>]*"|rel="nofollow noopener noreferrer"|style="[a-z0-9:;.#% -]*"|class="(?:big|table-wrap)"|role="region"|aria-label="Table"|tabindex="0"))*$/, tag);
    }
    assert.doesNotMatch(html, /alert\(1\)/);
    assert.match(html, /&lt;script&gt;alert\(2\)/);
  }
  assert.equal(formatOf(kept, '', 'in'), kept, 'reading it again changes nothing');
});

test('a web address in the words gets a link that goes all the way, or none', () => {
  const sent = (html: string) => emailHtml(formatOf(html, '', 'in')!).replace(/ style="[^"]*"/g, '');
  assert.equal(sent('<b>https://example.org</b>/account?a=1&amp;b=2. <i>Yes</i>'), '<div><a href="https://example.org/account?a=1&amp;b=2"><b>https://example.org</b>/account?a=1&amp;b=2</a>. <i>Yes</i></div>');
  assert.equal(sent('<i>See</i> https://example.org/a and <b>https://example.org/b</b>'), '<div><i>See</i> <a href="https://example.org/a">https://example.org/a</a> and <a href="https://example.org/b"><b>https://example.org/b</b></a></div>');
  assert.equal(sent('https://example.org<a href="https://example.net/">/account</a>'), '<div>https://example.org<a href="https://example.net/">/account</a></div>');
});

test('normal words inside bold, slanted or big ones stay normal', () => {
  assert.equal(out('<b>Bold <span style="font-weight:normal">plain</span></b>', 'Bold plain'), '<div><b>Bold </b>plain</div>');
  assert.equal(out('<div style="font-style:italic">One <span style="font-style:normal">two</span> <i style="font-weight:bold">three</i></div>', 'One two three'), '<div><i>One </i>two<i> </i><b><i>three</i></b></div>');
  assert.equal(out('<p>These are the words of the day.</p><font size="5">Big <span style="font-size:small">small</span></font>', 'These are the words of the day.\nBig small'), '<p>These are the words of the day.</p>\n<div><big>Big </big>small</div>');
  assert.equal(out('<span style="font:italic bold 14px/1.5 Arial">Both <span style="font:14px Arial">none</span></span>', 'Both none'), '<div><b><i>Both </i></b>none</div>');
  assert.equal(out('<b>Total &euro;10</b>', 'Total €10'), '<div><b>Total €10</b></div>');
});

test('hidden things stay hidden, however they are hidden or deep they are', () => {
  for (const how of ['hidden', 'style="display:none"', 'style="font-size:0"']) assert.equal(formatOf(`<b>Yes</b><img data-emoji="\u{1f642}" ${how}>`, 'Yes', 'in'), '<div><b>Yes</b></div>');
  assert.equal(formatOf('<span style="font-size:0"><img data-emoji="\u{1f642}"></span><img data-emoji="words"><b>Yes</b>', 'Something else', 'in'), '<div><b>Yes</b></div>');
  assert.equal(formatOf('<b>Yes</b><img data-emoji="🙂">', 'Yes 🙂', 'in'), '<div><b>Yes</b>🙂</div>');
  for (const how of ['display:none', 'font-size:0rem', 'font-size: 0 !important', 'font:0/0 a', 'opacity:0', 'opacity:0.0', 'visibility:hidden', 'mso-hide:all', 'max-height:0;overflow:hidden',
    'display:none;display:invalid', 'visibility:hidden;visibility:maybe', 'opacity:0;opacity:0px', 'font-size:0;font-size:big', 'max-height:0;overflow:hidden;overflow:yes', 'height:0;overflow:hidden;overflow:visible invalid', 'height:0;overflow:auto hidden', 'display:/* x */none', 'display:\\6e one', 'color:red/*;*/;display:none/*'])
    assert.equal(formatOf(`<div style="${how}">Not <i>this</i></div><b>Yes</b>`, 'Yes', 'in'), '<div><b>Yes</b></div>', how);
  assert.equal(formatOf('<div style="display:none !important;display:block">Not this</div><b>Yes</b>', 'Yes', 'in'), '<div><b>Yes</b></div>');
  assert.equal(formatOf('<b style="opacity:0.8;display:none;display:block;max-height:0">Yes</b>', 'Yes', 'in'), '<div><b>Yes</b></div>');
  assert.equal(formatOf('<div style="font-size:0">no <span style="font-size:1em">no</span> <span style="font-size:100%">no</span></div><b>Yes</b>', 'Yes', 'in'), '<div><b>Yes</b></div>', 'a part of nothing');
  assert.equal(formatOf('<div style="font-size:0px">no<div style="font-size:13px"><b>Yes</b></div>no</div>', 'Something else', 'in'), '<div><b>Yes</b></div>', 'as newsletters take the space out between their boxes');
  const deep = (n: number) => `${'<div>'.repeat(n)}<b>Yes</b><span hidden>no</span>${'</div>'.repeat(n)}`;
  assert.equal(formatOf(deep(50), 'Something else', 'in'), '<div><b>Yes</b></div>');
  assert.equal(formatOf(deep(150), 'Something else', 'in'), null, 'its words are there, and its formatting is not followed that far');
  assert.equal(formatOf(deep(199), 'Something else', 'in'), '', 'too deep to follow');
});

test('a link on the page says where it goes, and opens only when its email is from who it says', () => {
  const link = (href: string, words: string, links = true) => pageHtml(`<div><a href="${href}">${words}</a></div>`, links).replace(/ rel="[^"]*"/, '');
  assert.equal(link('https://www.example.org/a', 'example.org'), '<div><a href="https://www.example.org/a">example.org</a></div>');
  assert.match(link('https://k.example.net/', 'www.bank.example.org'), /<\/a> \(k\.example\.net\)/);
  assert.match(link('https://bank.example.org@k.example.net/', 'https://bank.example.org/'), /<\/a> \(k\.example\.net\)/);
  assert.match(link('https://ex.net/', 'www.annex.net'), /<\/a> \(ex\.net\)/, 'the end of another name is not its name');
  assert.equal(link('https://k.example.net/', 'Pay \u202ehere'), '<div><a href="https://k.example.net/">Pay here</a> (k.example.net)</div>', 'nothing turns the address around');
  assert.match(link('mailto:%E2%80%AEpat@example.org', 'Write to Pat'), /<\/a> \(pat@example\.org\)/);
  assert.match(link('mailto:pat@example.org', 'Write to Pat'), /<\/a> \(pat@example\.org\)/);
  assert.match(link('mailto:pat@example.org?subject=Hi&amp;BCC=a+b@example.net,c@example.net', 'pat@example.org'), /<\/a> \(pat@example\.org, a\+b@example\.net, c@example\.net\)/, 'everyone it would write to');
  assert.match(link('mailto:%FF@example.org', 'Write'), /<\/a> \(%FF@example\.org\)/, 'an address that is not written right');
  assert.equal(link('https://k.example.net/', '<b>Open</b> it', false), '<div><b>Open</b> it (k.example.net)</div>');
  assert.equal(safeHref('https://www.google.com/url?q=javascript:alert(1)'), 'https://www.google.com/url?q=javascript:alert(1)');
});

test('headings go under the one on the page, and lists, quotes and tables hold together', () => {
  const kept = formatOf('<h2>One</h2><h4>Two</h4><ul><li>a</li><ul><li>b</li></ul></ul><ol start="3"><li><p>c</p></li></ol><blockquote><p>q</p></blockquote><hr><p>end</p>', '', 'in')!;
  assert.equal(flat(kept), '<h2>One</h2><h4>Two</h4><ul><li>a<ul><li>b</li></ul></li></ul><ol start="3"><li><p>c</p></li></ol><blockquote><p>q</p></blockquote><hr><p>end</p>');
  assert.match(pageHtml(kept, true), /<h3>One<\/h3>\n<h4>Two<\/h4>/);
  const news = '<table width="600"><tr><td><table><tr><td><h1>News</h1></td></tr><tr><td><p>Hello <b>all</b></p></td></tr></table></td></tr></table>';
  assert.equal(flat(formatOf(news, '', 'in')), '<h1>News</h1><p>Hello <b>all</b></p>', 'a table that only places things is no table');
  assert.equal(formatOf('<b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:700">A</span> <span style="font-style:italic;text-decoration:underline">b</span></p></b>', '', 'in'), '<p><b>A</b> <i><u>b</u></i></p>', 'as Google Docs copies it');
  assert.equal(formatOf('<div style="font-size:20px">All of it is big, and <b>some</b> is bold.</div>', '', 'in'), '<div>All of it is big, and <b>some</b> is bold.</div>');
  assert.equal(formatOf('<p dir="rtl"><b>שלום</b></p>', '', 'in'), '<p dir="rtl"><b>שלום</b></p>');
  assert.equal(htmlText('<p>Caf&eacute;&nbsp;&#233; &Eacute; &nope;</p>'), 'Café é É &nope;');
});

test('odd and endless markup is read in one go', () => {
  const start = performance.now();
  for (const bit of ['<', '<b>', '<div>', '</i>', '<b></i>', '<a href="', "<a x='", '<!--', '<td>', '<table>', '<li>', '<ul>', '&', '&#', '<style>', '<b>a</b>', '<p>a', 'a <i>b</i> ', '<!', '<a ', '\n ', '<table><tr><td>a<td>'])
    for (const [own, way] of [['a', 'in'], ['a '.repeat(20_000), 'out'], ['<a a a> '.repeat(5000), 'out']] as const) formatOf(bit.repeat(Math.floor(490_000 / bit.length)), own, way);
  assert.ok(performance.now() - start < 30_000, `${Math.round(performance.now() - start)} ms`);
});
