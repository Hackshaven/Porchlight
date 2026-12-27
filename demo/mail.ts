// Made-up email to and from the board's shared addresses, for the public demo. The visitor holds
// secretary@. Example addresses only, and nothing in it could be mistaken for a real company.

type Add = (sql: string, ...values: unknown[]) => void;

/** The visitor's name on what they send. */
const VISITOR = 'Casey Birch';
const DOMAIN = 'example.org';

interface SampleLetter {
  /** Written by someone outside, or the email of whoever at the board wrote it. */
  by: { name: string; email: string } | 'visitor' | 'priya';
  ago: number;
  minutes: number;
  text: string;
  /** Its formatting, as the site keeps it (src/mail-format.ts). */
  html?: string;
  cc?: string[];
  files?: Array<{ name: string; type: string; length: number }>;
  /** Why it didn't go out. */
  error?: string;
}

interface SampleThread {
  office: string;
  subject: string;
  with: { name: string; email: string };
  waits?: boolean;
  spam?: number;
  kept?: 'board';
  about?: [kind: 'project' | 'date', id: string];
  letters: SampleLetter[];
}

const closing = { name: 'Rowan Ellery', email: 'rowan@closings.example.org' };
const pumps = { name: 'Pondside Pumps (sample)', email: 'office@pondside.example.org' };
const bank = { name: 'First Example Bank (sample)', email: 'business@bank.example.org' };
const school = { name: 'Marlowe Finch', email: 'marlowe@school.example.org' };
const junk = { name: 'Roof Deals (sample)', email: 'deals@offers.example.org' };

const THREADS: SampleThread[] = [
  {
    office: 'secretary', subject: 'Parking at the school concert', with: school,
    letters: [
      { by: 'visitor', ago: 3, minutes: 610, text: 'Hello Marlowe,\n\nThe board is happy for families to use the guest spaces by the green on the night of the concert. Please ask them to leave the two spaces by the mailboxes free.', error: 'E_DELIVERY_FAILED' },
    ],
  },
  {
    office: 'treasurer', subject: 'Your certificate renews next month', with: bank, about: ['date', 'D-2'],
    letters: [
      { by: bank, ago: 9, minutes: 540, text: 'Good morning,\n\nThe association\'s 12-month certificate comes due next month. If we hear nothing, it renews for another 12 months at that day\'s rate.\n\nCould you tell us in writing by the 20th what the board would like to do?\n\nFirst Example Bank (sample)', files: [{ name: 'certificate-notice.pdf', type: 'application/pdf', length: 148_000 }] },
      { by: 'priya', ago: 8, minutes: 1180, text: 'Thank you. The board talks about this at its next meeting, which is before the 20th. I\'ll write to you the day after.' },
    ],
  },
  {
    office: 'secretary', subject: 'Fountain pump: a third bid', with: pumps, about: ['project', 'G-1'],
    letters: [
      { by: 'visitor', ago: 6, minutes: 600, text: 'Hello,\n\nWe\'re replacing the pump in our pond fountain and have two bids so far. Would you like to send one? It\'s a half-horsepower pump, about 40 feet from the power box.\n\nWe\'d need it by the end of next week.' },
      { by: pumps, ago: 5, minutes: 845, text: 'Hi Casey,\n\nWe\'d be glad to. Our bid is attached, and here is the short version:\n\n*What* *Price*\nPump, with a three-year warranty $1,850\nWiring $550\n*Total* *$2,400*\n\nWe can start *two weeks* after you say yes.\n\nPondside Pumps (sample)', html: '<div>Hi Casey,</div><div><br></div><div>We\'d be glad to. Our bid is attached, and here is the short version:</div><table><tr><th>What</th><th>Price</th></tr><tr><td>Pump, with a three-year warranty</td><td>$1,850</td></tr><tr><td>Wiring</td><td>$550</td></tr><tr><td><b>Total</b></td><td><b>$2,400</b></td></tr></table><div>We can start <b>two weeks</b> after you say yes.</div><div><br></div><div>Pondside Pumps (sample)</div>', files: [{ name: 'pump-bid.pdf', type: 'application/pdf', length: 96_000 }] },
      { by: 'visitor', ago: 5, minutes: 1090, text: 'Thank you, this is just what we needed. The board decides at its next meeting, and I\'ll let you know either way.' },
    ],
  },
  {
    office: 'president', subject: 'Advice on the shared wall question', with: { name: 'Quinn Harper', email: 'quinn@law.example.org' }, waits: true, kept: 'board',
    letters: [
      { by: { name: 'Quinn Harper', email: 'quinn@law.example.org' }, ago: 2, minutes: 930, text: 'Hello Priya,\n\nHere is my answer to the board\'s question about the shared wall. It\'s advice from the association\'s attorney, so please keep it to the board.\n\nI can join the start of your next meeting if that helps.' },
    ],
  },
  {
    office: 'secretary', subject: 'Papers for a sale on Orchard Lane', with: closing, waits: true,
    letters: [
      { by: closing, ago: 1, minutes: 555, cc: ['jordan.lee@example.org'], text: 'Hello,\n\nWe\'re handling a sale on Orchard Lane that closes in two weeks. Could you send us:\n\n1. The rules and the budget for this year\n2. The minutes of the last two board meetings\n3. Who to ask about unpaid dues\n\nOur form is attached, or you can fill it in on our site. *Friday* would be a great help.\n\nRowan Ellery\nExample Closings (sample)', html: '<div>Hello,</div><div><br></div><div>We\'re handling a sale on Orchard Lane that closes in two weeks. Could you send us:</div><ol><li>The rules and the budget for this year</li><li>The minutes of the last two board meetings</li><li>Who to ask about unpaid dues</li></ol><div>Our form is attached, or you can <a href="https://closings.example.org/form">fill it in on our site</a>. <b>Friday</b> would be a great help.</div><div><br></div><div>Rowan Ellery</div><div>Example Closings (sample)</div>', files: [{ name: 'association-form.pdf', type: 'application/pdf', length: 212_000 }] },
    ],
  },
  {
    office: 'secretary', subject: 'FINAL NOTICE: your free roof is waiting', with: junk, spam: 4,
    letters: [{ by: junk, ago: 4, minutes: 200, text: 'Dear board, you have been chosen for a free roof. Click here today to claim it.' }],
  },
];

/** The copies and holders go to the visitor's own sign-in, and to people from the Accounts page. */
export function mailSamples(add: Add, at: (ago: number, minutes?: number) => string, staff: string): void {
  const priya = 'priya.shah@example.org';
  const HOLDERS: Array<[office: string, email: string, name: string, from: number, until?: number]> = [
    ['treasurer', 'pat.olsen@example.org', 'Pat Olsen', 390, 45],
    ['president', priya, 'Priya Shah', 118],
    ['secretary', staff, VISITOR, 118],
    ['treasurer', priya, 'Priya Shah', 45],
    ['management', 'jamie.cole@example.org', 'Jamie Cole', 30],
  ];
  for (const [office, email, name, from, until] of HOLDERS) {
    add('INSERT INTO mail_holders (office, email, name, started_at, started_by, ended_at, ended_by) VALUES (?, ?, ?, ?, ?, ?, ?)', office, email, name, at(from, 30), staff, until ? at(until) : null, until ? staff : null);
  }
  const now = (office: string) => HOLDERS.filter((h) => h[0] === office && !h[4]).map((h) => h[1]);
  let id = 0;
  THREADS.forEach((t, i) => {
    const thread = i + 1;
    const own = `${t.office}@${DOMAIN}`;
    const first = t.letters[0];
    const last = t.letters[t.letters.length - 1];
    add('INSERT INTO mail_threads (id, key, office, subject, who, started_at, last_at, waits, kept_to, spam_at, about_kind, about_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      thread, `samplethreadnumber${'abcdefgh'[i]}a`, t.office, t.subject, typeof first.by === 'object' ? t.with.name : t.with.email, at(first.ago, first.minutes), at(last.ago, last.minutes), Number(Boolean(t.waits || t.spam)), t.kept ?? null,
      t.spam === undefined ? null : at(t.spam, 480), t.about?.[0] ?? null, t.about?.[1] ?? null);
    let before: number | null = null;
    for (const l of t.letters) {
      id++;
      const when = at(l.ago, l.minutes);
      const from = typeof l.by === 'object' ? l.by : null;
      const by = l.by === 'visitor' ? { name: VISITOR, email: staff } : { name: 'Priya Shah', email: priya };
      const files = (l.files ?? []).map((f, n) => ({ ...f, at: 2000 + n, encoding: 'base64' }));
      add(
        `INSERT INTO mail_messages (id, thread_id, direction, mime_id, sender, sender_email, to_list, cc_list, subject, text, html, trusted, stored, files, at, read_at, answers, sent_by, tried_at, sent_at, error, copied)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        id, thread, from ? 'in' : 'out', l.error ? null : `sample-${id}@${DOMAIN}`, from?.name ?? by.name, from?.email ?? own, JSON.stringify([from ? own : t.with.email]), JSON.stringify(l.cc ?? []),
        l === first ? t.subject : `Re: ${t.subject}`, l.text, l.html ?? null, from ? 1 : null, from ? `mail/sample/${id}.eml` : null, JSON.stringify(files), when, when, from ? null : before, from ? null : by.email, from ? null : when, from || l.error ? null : when, l.error ?? null,
      );
      if (from) before = id;
      if (from && !t.kept) for (const email of now(t.office)) add('INSERT INTO mail_copies (message_id, email, at, ok) VALUES (?, ?, ?, 1)', id, email, at(l.ago, l.minutes + 1));
    }
    if (t.spam !== undefined) add("INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, 'mail:spam', ?)", at(t.spam, 480), staff, `mail ${thread}`);
    if (t.kept) add("INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, 'mail:keep', ?)", at(last.ago, last.minutes + 60), priya, `mail ${thread}: ${t.kept}`);
    if (t.about) add("INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, 'mail:file', ?)", at(last.ago, last.minutes + 5), t.office === 'treasurer' ? priya : staff, `mail ${thread}: ${t.about[1]}`);
  });
}
