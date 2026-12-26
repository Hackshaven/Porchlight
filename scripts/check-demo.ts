// Checks a published demo the way a visitor would use it.
//
//   node scripts/check-demo.ts https://your-demo-address
//
// Run it after each deploy. It asks the AI helper one question, which counts toward the
// demo's daily share, and starts one private copy, which erases itself after a day.
// test/check-demo.test.ts runs it on the demo here, so it keeps up with the pages.

export {}; // so TypeScript reads this file as a module

const base = new URL(process.argv[2] || 'http://localhost:8787').origin;
const jar = new Map<string, string>();
let failed = false;

async function visit(path: string, form?: Record<string, string>): Promise<{ status: number; text: string }> {
  const response = await fetch(base + path, {
    method: form ? 'POST' : 'GET',
    redirect: 'manual',
    headers: { origin: base, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
    body: form && new URLSearchParams(form),
  });
  for (const line of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
    jar.set(name, value);
  }
  return { status: response.status, text: await response.text() };
}

function check(what: string, ok: boolean, detail = ''): void {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${detail}`}`);
}

const sleep = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));

// A first deploy can take a minute to reach everywhere, the visitors' databases last.
for (let i = 0; i < 24; i++) {
  if (await visit('/desk/requests').then((r) => r.status === 200 && r.text.includes('A-0001'), () => false)) break;
  await sleep(5);
}

async function round(): Promise<void> {
  for (const [path, words] of [
    ['/', '<h1>Ask Acorn</h1>'],
    ['/ask?q=gutters', 'Matches for “gutters”'],
    ['/calendar', 'Keep it in your own calendar'],
    ['/calendar.ics', 'BEGIN:VEVENT'],
    ['/demo', 'community.json'],
    ['/explorer', 'Who fixes this?'],
    ['/help', 'How do I'],
    ['/explorer?tour=site.fixes', 'Step 2 of'],
    ['/map?tour=site.map', 'Look around in 3D'],
    ['/desk?tour=desk.home', 'Step 1 of'],
    ['/faq?q=fense', 'how tall can it be'],
    ['/desk/answers', 'Bring in a file'],
    ['/library?q=fence', 'Declaration'],
    ['/map/map.json', 'walks'],
    ['/desk', 'need the board'],
    ['/desk/requests', 'A-0001'],
    ['/forms/exterior-change', 'What do you want to change?'],
    ['/demo/inbox', 'Emails'],
  ]) {
    const { status, text } = await visit(path);
    check(path, status === 200 && text.includes(words), `answered ${status}`);
  }

  const signin = await visit('/demo/signin', {});
  const me = await visit('/me');
  check('signing in as the sample owner', signin.status === 303 && me.text.includes('Orchard Lane'), `answered ${signin.status}, then ${me.status}`);

  const question = 'Can I build a fence?';
  const ask = await visit('/ask', { q: question });
  const answer = /<section class="card say answer"[^>]*>([\s\S]*?)<\/section>/.exec(ask.text)?.[1] || '';
  // The page also has a panel for no match, no answer and a busy AI. Only a real answer cites a passage.
  check('the AI helper', ask.status === 200 && /<h2[^>]*>[^<]*'s answer<\/h2>/.test(answer) && !answer.includes("don't seem to answer") && /\[\d+\]/.test(answer.replace(/<[^>]+>/g, '')), `answered ${ask.status}${answer ? ' without a cited answer' : ''}`);
  console.log(`\n${question}\n${answer.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}`);
}

// For a few seconds after a deploy, some requests still reach the version before it, which
// doesn't know the copy this visitor just started. So a failed round gets two more tries.
for (let left = 2; ; left--) {
  failed = false;
  jar.clear();
  await round();
  if (!failed || !left) break;
  console.log('\nTrying again in 15 seconds.\n');
  await sleep(15);
}
if (failed) process.exitCode = 1;
