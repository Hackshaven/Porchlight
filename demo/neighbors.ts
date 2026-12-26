// Made-up neighbors for the public demo: twelve cards, a few posts in Lend a hand, a conversation with
// the sample resident, and two reports waiting for someone to look. First names only, and example.org.

interface NeighborCard {
  name: string;
  /** Left out for someone who is already among the sample people. */
  home?: { label: string; type: string; paint?: string };
  place: string;
  /** The pattern and the set of colors, from src/quilts.ts. */
  quilt: [block: number, color: number];
  ask: string;
  likes: string[];
  pets?: string;
  langs?: string;
  /** Days ago they shared it. */
  joined: number;
}

interface NeighborPost {
  who: string;
  kind: 'ask' | 'offer';
  title: string;
  more: string;
  ago: number;
  /** How many days it stays up. */
  days: number;
}

interface MessageText {
  /** Written by the sample resident. */
  mine: boolean;
  ago: number;
  minutes: number;
  text: string;
}

/** The sample resident, whose own card isn't shared yet, so a visitor can fill it in. */
const JORDAN = 'p_sample-jordan';
const id = (name: string) => `p_sample-${name.toLowerCase()}`;

export const NEIGHBORS: NeighborCard[] = [
  { name: 'June', home: { label: '6 Orchard Lane', type: 'rowhome', paint: 'A' }, place: 'type:rowhome', quilt: [1, 1], ask: "the piano I'm finally learning", likes: ['Music', 'Quilting', 'mysteries'], joined: 21 },
  { name: 'Owen', home: { label: '2 Orchard Lane', type: 'rowhome', paint: 'A' }, place: 'street:Orchard Lane', quilt: [4, 2], ask: 'a bike that squeaks', likes: ['Bikes', 'Dogs', 'Making things'], pets: 'Biscuit, a very slow beagle', joined: 20 },
  { name: 'Marisol', home: { label: '8 Orchard Lane', type: 'rowhome', paint: 'A' }, place: 'street:Orchard Lane', quilt: [7, 3], ask: "what's overhead tonight", likes: ['Stargazing', 'Camping'], langs: 'English, Spanish and Portuguese', joined: 18 },
  { name: 'Theo', home: { label: '1 Orchard Lane', type: 'rowhome', paint: 'B' }, place: '', quilt: [2, 2], ask: 'anything but work', likes: [], joined: 17 },
  { name: 'Gil', home: { label: '3 Orchard Lane', type: 'rowhome', paint: 'B' }, place: 'street:Orchard Lane', quilt: [0, 2], ask: 'trucks older than I am', likes: ['barbecue', 'old trucks', "June's terrible piano"], joined: 15 },
  { name: 'Kenji', home: { label: '5 Orchard Lane', type: 'rowhome', paint: 'B' }, place: 'type:rowhome', quilt: [6, 1], ask: 'soup, any kind', likes: ['Trails', 'Cooking', 'Chess'], langs: 'English and Japanese', joined: 14 },
  { name: 'Hattie', home: { label: '7 Orchard Lane', type: 'rowhome', paint: 'B' }, place: 'street:Orchard Lane', quilt: [2, 3], ask: 'getting a dog to like the vet', likes: ['Dogs', 'Baking', 'Crosswords'], pets: 'Moose, who is a dachshund', joined: 12 },
  { name: 'Desmond', home: { label: '10 Maple Court', type: 'rowhome', paint: 'B' }, place: 'street:Maple Court', quilt: [5, 0], ask: 'planting for bees', likes: ['Gardening', 'Photography'], joined: 11 },
  { name: 'Bram', home: { label: '12 Maple Court', type: 'house' }, place: 'street:Maple Court', quilt: [7, 2], ask: 'tying a fly without swearing', likes: ['Dogs', 'Camping', 'fly fishing'], pets: 'Juniper, a retriever', joined: 9 },
  { name: 'Lucille', home: { label: '14 Maple Court', type: 'house' }, place: 'type:house', quilt: [3, 1], ask: 'the quilt that took me ten years', likes: ['Gardening', 'Books', 'Quilting'], joined: 7 },
  { name: 'Alex', place: 'street:Maple Court', quilt: [4, 0], ask: 'fixing a wobbly chair', likes: ['Music', 'Making things'], langs: 'English and Korean', joined: 5 },
  { name: 'Cora', home: { label: '18 Maple Court', type: 'house' }, place: 'street:Maple Court', quilt: [7, 1], ask: 'socks, which I knit constantly', likes: ['Baking', 'Knitting', 'mysteries'], pets: 'Dot, a cat with opinions', joined: 3 },
];

export const POSTS: NeighborPost[] = [
  { who: 'June', kind: 'ask', title: 'Clear my back patio after a big snow', more: "It's about the size of a parking spot. Cocoa provided.", ago: 4, days: 30 },
  { who: 'Alex', kind: 'ask', title: 'Help moving a workbench', more: "It's heavy and awkward. Two people and ten minutes should do it.", ago: 3, days: 14 },
  { who: 'Theo', kind: 'ask', title: 'Borrow a stud finder for an afternoon', more: 'Three shelves, one chance to get it right.', ago: 1, days: 7 },
  { who: 'Owen', kind: 'offer', title: 'An 8-foot stepladder to borrow', more: "It lives in my garage and doesn't get out much. Bike pump, too.", ago: 6, days: 30 },
  { who: 'Desmond', kind: 'offer', title: 'Tomato advice, and seedlings in May', more: "I always start too many. Say hello now and I'll save you some.", ago: 5, days: 30 },
  { who: 'Marisol', kind: 'offer', title: 'A look at Jupiter through my telescope', more: 'On the green, the next clear Friday. Bundle up.', ago: 2, days: 14 },
  { who: 'Gil', kind: 'offer', title: 'My cousin cleans houses', more: 'First visit is half price if you mention me.', ago: 2, days: 30 },
];

/** Between Jordan and one neighbor. */
export const TALKS: Array<{ with: string; about: string; messages: MessageText[]; read: number }> = [
  {
    with: 'June', about: 'Clear my back patio after a big snow', read: 3,
    messages: [
      { mine: true, ago: 3, minutes: 970, text: "Happy to. I have a wide shovel, and I'm usually out early on snow days." },
      { mine: false, ago: 3, minutes: 1052, text: 'Oh, that would be wonderful. The gate sticks, so give it a good push. There will be cocoa.' },
      { mine: true, ago: 3, minutes: 1060, text: 'Cocoa accepted. See you after the next one.' },
    ],
  },
  { with: 'Owen', about: '', read: 0, messages: [{ mine: false, ago: 1, minutes: 1115, text: "Hi Jordan! Was that your bike I heard squeaking past this morning? I have oil, and I'd be glad to look." }] },
];

type Add = (sql: string, ...values: unknown[]) => void;

export function neighborSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string): void {
  const number = (name: string) => NEIGHBORS.findIndex((n) => n.name === name) + 1;
  for (const n of NEIGHBORS) {
    if (n.home) {
      const home = `h_sample-${n.home.label.toLowerCase().replace(/^(\d+) (\w+).*/, '$2-$1')}`;
      add('INSERT INTO people (id, email, created_at) VALUES (?, ?, ?)', id(n.name), `${n.name.toLowerCase()}@example.org`, at(n.joined + 8));
      add('INSERT INTO homes (id, label, home_type, paint_group, created_at) VALUES (?, ?, ?, ?, ?)', home, n.home.label, n.home.type, n.home.paint ?? null, at(n.joined + 8));
      add("INSERT INTO memberships (person_id, home_id, role, verified_at) VALUES (?, ?, 'owner', ?)", id(n.name), home, at(n.joined + 7));
    }
    card(add, id(n.name), n, at(n.joined, 600), true);
  }
  card(add, JORDAN, { name: 'Jordan', place: '', quilt: [2, 0], ask: '', likes: [], joined: 3 }, at(3, 960), false);

  for (const p of POSTS) add('INSERT INTO neighbor_posts (person_id, kind, title, more, until, created_at) VALUES (?, ?, ?, ?, ?, ?)', id(p.who), p.kind, p.title, p.more, day(p.ago - p.days), at(p.ago, 700));

  let written = 0;
  TALKS.forEach((t, i) => {
    // The lower id comes first, and Jordan's is lower than either of theirs.
    const first = t.messages[0];
    const last = t.messages[t.messages.length - 1];
    const from = (m: MessageText) => (m.mine ? JORDAN : id(t.with));
    add('INSERT INTO neighbor_talks (id, a_id, b_id, started_by, a_seen, b_seen, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', i + 1, JORDAN, id(t.with), from(first), written + t.read, written + t.messages.length, at(first.ago, first.minutes), at(last.ago, last.minutes));
    for (const m of t.messages) add('INSERT INTO neighbor_messages (talk_id, from_id, about, body, at) VALUES (?, ?, ?, ?, ?)', i + 1, from(m), m === first ? t.about : '', m.text, at(m.ago, m.minutes));
    written += t.messages.length;
  });

  const report = (kind: string, ref: number, field: string, text: string, why: string, whose: string, by: string, ago: number) =>
    add('INSERT INTO neighbor_reports (kind, ref, field, text, why, person_id, name, by_person, hides, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)', kind, ref, field, text, why, id(whose), whose, id(by), at(ago, 800));
  report('line', number('Gil'), 'likes', "June's terrible piano", "It's about another neighbor", 'Gil', 'June', 1);
  const cousin = POSTS.findIndex((p) => p.who === 'Gil');
  report('post', cousin + 1, '', `${POSTS[cousin].title}\n${POSTS[cousin].more}`, "It's selling something", 'Gil', 'Cora', 1);
  add("INSERT INTO neighbor_words (word, state, at, by) VALUES ('fly fishing', 'listed', ?, ?)", at(8, 640), staff);
}

function card(add: Add, person: string, n: NeighborCard, when: string, shared: boolean): void {
  add('INSERT INTO neighbor_cards (person_id, name, block, color, place, ask, likes, pets, langs, shared_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    person, n.name, n.quilt[0], n.quilt[1], n.place, n.ask, JSON.stringify(n.likes), n.pets ?? '', n.langs ?? '', shared ? when : null, when, when);
}
