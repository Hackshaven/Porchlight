// Takes owners' names, home addresses, emails and phone numbers out of a manager's writing before
// it is stored or read by an AI. Rules like these can miss a name or take out a business, so a
// person always sees the result, and can change it, before it's saved.

export interface CleanOptions {
  /** Names that stay where they're written in full: directors, the manager, vendors, and what the community itself is called. */
  known?: string[];
  /** The words were spoken and written down by a recorder, which can put two people's names side by side: "Riley Morgan". */
  spoken?: boolean;
}

export interface CleanText {
  text: string;
  /** How many names, addresses, emails and phone numbers were taken out. */
  removed: number;
  /** It's about one owner's money, so the whole of it is better left out. */
  hold: boolean;
  /** Two directors' first names stood together, "Riley Morgan", which could also be one owner. A person should look. */
  unsure: boolean;
}

export const NAME_REMOVED = '[name removed]';
export const ADDRESS_REMOVED = '[address removed]';
export const CONTACT_REMOVED = '[contact removed]';
/** What stands where a whole line was left out (see `hold`). */
export const HELD_LINE = "[left out: about one owner's account]";

const words = (list: string) => new Set(list.trim().split(/\s+/));

/** Words that show a capitalized phrase is a thing, a business or a date rather than a person. */
const NOT_A_PERSON = words(`
  january february march april may june july august september october november december
  monday tuesday wednesday thursday friday saturday sunday spring summer fall autumn winter christmas thanksgiving
  board boards director directors president vice secretary treasurer member members large manager managers management committee architectural
  meeting meetings workshop session annual quarterly special agenda minutes budget budgets ratification adoption audit review discussion planning update updates report reports
  association associations community communities neighborhood homeowner homeowners owner owners resident residents tenant hoa master
  declaration covenants covenant bylaws charter articles rules rule policy policies guidelines agreement contract contracts proposal proposals estimate estimates quote quotes bid bids invoice
  document documents portal information website email form forms notice notices letter calendar events event schedule
  item items total totals expense expenses revenue variance variances zoom online virtual
  financial financials finance statement statements reserve reserves operating fund funds assessment assessments enrichment collection collections insurance liability tax taxes income
  landscape landscaping landscapes lawn garden gardens plot plots box boxes tree trees shrub mulch irrigation sprinkler water watering winterization xeriscape xeriscaping grass
  roof roofing gutter gutters seamless siding paint painting painters concrete asphalt sidewalk sidewalks driveway deck decks railing fence fences fencing post posts gate gates trellis wall walls window windows door doors garage
  electric electrical electrician electricity meter panel power energy gas lighting light lights photocell photocells plumbing plumber boiler excavation excavating drain drainage sewer sump pump radon mitigation fiber optic internet snow ice removal pest pet dog trash recycling waste
  repair repairs maintenance replacement installation inspection inspections project projects work order orders construction contracting contractors restoration exterior interior building buildings townhome townhomes townhouse cottage cottages condo condos home homes house houses unit units lot lots
  pump pumps pools fountain fountains aquatic aquatics arborist arborists stone stucco masonry carpentry handyman hvac heating cooling glass chimney cleaning cleaners hauling disposal security technologies engineers engineering architects architecture realty property properties agency signs signage
  bank banks credit union law legal counsel attorney attorneys partners group company co inc llc corp corporation services service solutions systems supply design designs studio enterprises brothers sons associates professional
  city county state federal town district department authority utility public central resource resources grant survey conservation
  north south east west northern southern eastern western upper lower
  street streets lane circle drive road avenue court way place boulevard trail park pool clubhouse playground creek pond lake river mountain mountains valley canyon prairie
  restriction restrictions communication communications request requests pending possible possibly proposed broken new old current previous general administrative administration
  street st ln cir dr rd ave ct blvd pl
`);

/** Words that often start a sentence with a capital and aren't part of a name. */
const STARTERS = words(`
  a an the this that these those it its he she they we you i our their his her my your
  as at by for from if in into of on once only onto or per since so some such than then there though through to too under until up upon was were when where whether which while who why will with within without
  after again all also although and any are because been before being both but can could did do does due during each either every few had has have here how however is may might more most much must no nor not now off other out over please same should still very what would yes
  met sent spoke set cut held gave got made took wrote told found asked let kept paid put read ran saw left began begun brought sought
`);

/** How people start a sentence when they talk. "Hi Dana" is a greeting and a name, not a full name. */
const SPOKEN = words(`
  hi hello hey yeah yep yup nope ok okay alright um uh oh ah thanks thank sorry well right sure great good perfect absolutely exactly
`);

/** "I'm" and "Don't" start with a capital and are never a name. */
const CONTRACTION = /^(?:i|you|he|she|it|we|they|that|there|this|these|what|who|where|how|let|here)['’](?:m|ll|ve|re|d|s)$|n['’]t$/i;

/** Common given names, to spot a person where every word is capitalized, such as in a list of titles. */
const GIVEN = words(`
  aaron abigail adam adrian aidan alan albert alex alexander alexandra alexis alfred alice alicia alison allison alyssa amanda amber amy ana andrea andrew angel angela anita ann anna anne annette anthony antonio april arthur ashley audrey austin
  barbara beatrice becky ben benjamin bernard beth betty beverly bill billy blair bob bobby bonnie brad bradley brandon brenda brent brett brian brittany brooke bruce bryan caleb calvin cameron carl carla carlos carmen carol caroline carolyn carrie casey cassandra catherine cathy chad charlene charles charlotte cheryl chris christian christina christine christopher cindy claire clara clarence claudia clayton clifford cody colleen connie connor corey courtney craig crystal curtis cynthia
  dale dan dana daniel danielle danny darlene darrell darren dave david dawn dean deanna debbie deborah debra denise dennis derek diana diane don donald donna doris dorothy doug douglas duane dustin dwayne dylan earl eddie edith edna eduardo edward edwin eileen elaine eleanor elena elizabeth ellen emily emma eric erica erik erin ernest esther ethan eugene eva evan evelyn felicia felix florence frances francis francisco frank fred frederick
  gabriel gail gary gene geoffrey george gerald geraldine gilbert gina glen glenn gloria gordon grace greg gregory guy hannah harold harry harvey hayden hazel heather hector heidi helen henry herbert holly howard hunter ian irene isaac isabella jack jackie jacob jacqueline jaime james jamie jan jane janet janice jared jasmine jason jay jean jeanette jeff jeffrey jenna jennifer jeremy jerome jerry jesse jessica jesus jill jim jimmy jo joan joann joanne jodi joe joel john johnny jon jonathan jordan jorge jose joseph joshua joy joyce juan juanita judith judy julia julian julie justin
  kaitlyn karen karl kate katherine kathleen kathryn kathy katie kayla keith kelly ken kenneth kevin kim kimberly kristen kristin kristina kurt kyle lance larry laura lauren laurie lawrence leah lee leo leon leonard leroy leslie lewis liam lillian lily linda lisa logan lois lori louis louise lucas lucille lucy luis luke lydia lynn mackenzie madison marc marcia marcus margaret maria marie marilyn mario marion marissa marjorie mark marlene marsha marshall martha martin marvin mary mason mathew matt matthew maureen maurice max megan melanie melinda melissa melvin meredith michael michele michelle miguel mike mildred milton miranda mitchell molly monica morgan
  nancy naomi natalie natasha nathan nathaniel neil nicholas nicole nina noah nora norma norman oliver olivia oscar pam pamela patricia patrick patty paul paula pauline pedro peggy penny perry pete peter peyton philip phillip phyllis rachel ralph ramon randall randy raymond rebecca renee ricardo richard rick ricky riley rita rob robert roberta robin rodney roger roland ron ronald rosa rose rosemary ross roy ruben ruby russell ruth ryan
  sabrina sally sam samantha samuel sandra sara sarah scott sean sergio seth shane shannon sharon shaun shawn sheila shelby shelley sherri sherry shirley sidney skyler sophia stacey stacy stanley stella stephanie stephen steve steven stuart sue susan suzanne sylvia tamara tammy tanya tara taylor ted teresa terrance terri terry thelma theodore theresa thomas tiffany tim timothy tina todd tom tommy toni tony tonya tracey tracy travis trevor tricia troy tyler valerie vanessa vera vernon veronica vicki vickie victor victoria vincent viola violet virginia vivian walter wanda warren wayne wendy wesley whitney william willie yolanda yvonne zachary zoe
`);

export const STREETS = 'street st lane ln circle cir drive dr road rd avenue ave court ct way place pl boulevard blvd terrace ter trail trl parkway pkwy loop'.split(' ');
const IS_STREET = new Set(STREETS);
const STREET = `(?:${STREETS.flatMap((s) => [s, s[0].toUpperCase() + s.slice(1), s.toUpperCase()]).join('|')})`;
const CAPITALIZED = String.raw`\p{Lu}[\p{L}'’-]+`;
const ADDRESS = new RegExp(String.raw`(?<![\d.,:$/#-])(\d{1,5})(?:\s?-\s?\d{1,5})?\s+(?:[NSEW]\.?\s+)?(${CAPITALIZED})(\s+${CAPITALIZED})?(\s+${STREET}\b\.?)?`, 'gu');
const bare = (word: string) => word.toLowerCase().replace(/['’]s?$/, '').replace(/[^\p{L}-]/gu, '');

/** Money or trouble with an owner's account, which stays between the owner and the board. */
const ACCOUNT_MATTER = /\b(delinquen\w*|past due|balances?|owes?|owed|owing|unpaid|paid|payments?|payment plan|lien|liens|foreclos\w*|collections?|attorney|certified|hardship|bankrupt\w*|garnish\w*|lockbox|late fees?|fined?|fines|violations?)\b/i;

/** What a board talks about in a closed session, or shouldn't put in its minutes. */
const CLOSED = /\b(?:executive session|closed session|attorney|legal counsel|lawsuit|litigation|delinquen\w*|past due|liens?|foreclos\w*|(?:sent|send|turned over|went|gone|go) to collections?|in collections|payment plan|bankrupt\w*)\b/i;
export const soundsPrivate = (text: string) => CLOSED.test(text) || text.includes(HELD_LINE);

const CONTACT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?<![\d-])(?:\+?1[-. ])?(?:\(\d{3}\)\s?|\d{3}[-. ])?\d{3}[-.]\d{4}(?![\d-])|(?<![\d-])\d{3}[-.]\d{3}[-.]\d{4,6}(?![\d-])/g;

/**
 * Recorders also write a phone number with only spaces, or none. In a report, digits like that are a
 * table's or an invoice's. A comma or period with no space after it is inside an amount.
 */
const SPOKEN_NUMBER = /(?<![\d$-] ?|[.,])(?:\+?1[-. ]?)?(?:\(\d{3}\) ?\d{3} \d{4}|\d{3} \d{3} \d{4}|\d{10})(?!,?\d)/g;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** Ten digits however they're spaced, with the long hyphens a word processor puts in. */
const ANY_NUMBER = /(?<![\d$.,])(?:\+?1[-. ]?)?\(?\d{3}\)?[-./ \u00a0\u2010-\u2015]{0,3}\d{3}[-. \u00a0\u2010-\u2015]{0,3}\d{4}(?!,?\d)/g;
const LINK_OR_CONTACT = new RegExp(String.raw`https?:\/\/[^\s<>"]+|${CONTACT.source}|${ANY_NUMBER.source}`, 'g');

/**
 * Takes out emails and phone numbers from words that leave the site. It would rather take out an invoice's
 * number than leave a phone's. A web address keeps its digits, which are often a file's ID.
 */
export const withoutContacts = (text: string) => text.replace(LINK_OR_CONTACT, (found) => (/^https?:/.test(found) ? found.replace(EMAIL, CONTACT_REMOVED) : CONTACT_REMOVED));

function takeAddresses(text: string, count: () => void): string {
  return text.replace(ADDRESS, (all, number: string, first: string, second: string | undefined, street: string | undefined) => {
    const next = bare(second || '');
    const named = Boolean(street) || IS_STREET.has(next) || IS_STREET.has(bare(first));
    // With no street word, "2027 Budget" and "30 Days" aren't addresses, and neither is a year before a name.
    if (!named && (/^(19|20)\d\d$/.test(number) || number.length < 2 || NOT_A_PERSON.has(bare(first)) || STARTERS.has(bare(first)))) return all;
    count();
    // The match can take in a word after the street's name, which stays unless it's part of the address.
    const after = second && !street && !IS_STREET.has(next) ? second : '';
    const owns = /['’]s?$/.exec(after ? first : street || second || first)?.[0] || '';
    return `${ADDRESS_REMOVED}${owns}${after}`;
  });
}

/**
 * A file's name as words the rules can read, so "dana_reed-GateRequest" gives up its name: spaces where
 * there were none, and capitals only where a name or a street may be. People are more likely than
 * businesses here, so "Dana Reed Gate" isn't taken for a company's name.
 */
export function fileWords(name: string): string {
  const list = name.replace(/_+|(?<=\p{L})-+|-+(?=\p{L})/gu, ' ').replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ').split(/\s+/).filter(Boolean);
  // "water bill payment" and "mark lot lines" aren't about Bill or Mark.
  const person = (w: string | undefined) => Boolean(w) && GIVEN.has(bare(w!)) && !NOT_A_PERSON.has(bare(w!)) && !/^(bill|mark)$/.test(w!);
  const shouts = name === name.toUpperCase();
  return list.map((w, i) => {
    if (NOT_A_PERSON.has(bare(w))) return list.some(person) ? w.toLowerCase() : w;
    const word = shouts ? w.toLowerCase() : w;
    const surname = person(list[i - 1]) && (shouts || !/^\p{Lu}/u.test(list[i - 2] || ''));
    return person(w) || surname || /^\d+$/.test(list[i - 1] || '') ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  }).join(' ');
}

interface Token {
  text: string;
  word: string;
  start: number;
  capital: boolean;
  /** Starts a sentence or a line. */
  first: boolean;
}

function tokensOf(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/\p{Lu}\.(?=\s\p{Lu})|\p{L}[\p{L}'’-]*/gu)) {
    const before = text.slice(0, m.index).trimEnd();
    out.push({
      text: m[0],
      word: bare(m[0]),
      start: m.index,
      capital: (/^\p{Lu}[\p{Ll}'’]/u.test(m[0]) && !CONTRACTION.test(m[0])) || /^\p{Lu}\.$/u.test(m[0]),
      first: !before || (/[.!?:;•–—]$/.test(before) && !/\b\p{Lu}\.$/u.test(before)),
    });
  }
  return out;
}

/** Endings a company's name is often written without. */
const COMPANY_ENDING = new Set(['llc', 'inc', 'co', 'corp', 'ltd', 'company', 'corporation']);

/** How a name sounds, more or less, so that a recorder's "Catherine" is still "Kathryn". Too short a name says nothing. */
export function soundOf(word: string): string {
  const first = /^[aeiou]/.test(word) ? word[0] : '';
  const key = first + word.replace(/ph/g, 'f').replace(/gh/g, '').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/g(?=[eiy])/g, 'j').replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/[^a-z]|[aeiouyh]/g, '').replace(/(.)\1+/g, '$1');
  return key.length > 1 ? key : '';
}

interface FirstNames {
  /** The words of each known person's name after the first, under the first one. */
  words: Map<string, Set<string>>;
  sounds: Set<string>;
}

/** The first names of the people among the known names. A company's first word isn't one. */
function firstNamesOf(known: string[]): FirstNames {
  const out: FirstNames = { words: new Map(), sounds: new Set() };
  for (const entry of known) {
    const parts = tokensOf(entry);
    // "Riley Stone" is a person, though stone is a thing, too. "Harbor Stone" could be either, so it isn't.
    const given = parts.length > 0 && GIVEN.has(parts[0].word);
    if (parts.length > 3 || parts.some((t) => !t.capital) || (parts.length === 1 && !given) || (!(given && parts.length === 2) && parts.some((t) => NOT_A_PERSON.has(t.word)))) continue;
    const [first, ...rest] = parts.map((t) => t.word);
    if (!first) continue;
    out.words.set(first, new Set([...(out.words.get(first) || []), ...rest]));
    if (soundOf(first)) out.sounds.add(soundOf(first));
  }
  return out;
}

type KnownFinder = (tokens: Token[], text: string, first?: FirstNames) => Set<number>;

/**
 * Finds where a known name stands complete in a text. Part of one, such as the first name it shares with an owner, doesn't
 * count, unless `first` is given: then a known person's first name on its own does, too.
 */
function knownFinder(known: string[]): KnownFinder {
  // Each name as its words, under the first one, longest first.
  const names = new Map<string, string[][]>();
  const add = (parts: string[]) => {
    if (parts.join('').length > 1) names.set(parts[0], [...(names.get(parts[0]) || []), parts].sort((a, b) => b.length - a.length));
  };
  for (const entry of known) {
    // "Juniper Services (gates)" and "Reed Paving / Green Row" are also known by their parts.
    for (const name of new Set([entry, ...entry.split(/[()/,;]|\b(?:and|or)\b/)])) {
      const parts = tokensOf(name).map((t) => t.word);
      add(parts);
      if (parts.length > 2 && COMPANY_ENDING.has(parts[parts.length - 1])) add(parts.slice(0, -1));
    }
  }
  return (tokens, text, first) => {
    const kept = new Set<number>();
    const end = (t: Token) => t.start + t.text.length;
    // The words of a name can have a dot, an "&" or a line's end between them, and not much more.
    const runs = (i: number, parts: string[]) => parts.every((w, n) => tokens[i + n]?.word === w && (!n || tokens[i + n].start - end(tokens[i + n - 1]) <= 3));
    const mayBeName = (t: Token | undefined) => Boolean(t?.capital) && !NOT_A_PERSON.has(t!.word) && !(t!.first && !GIVEN.has(t!.word));
    const touch = (a: Token, b: Token) => !text.slice(end(a), b.start).trim();
    for (let i = 0; i < tokens.length; i++) {
      const { word, capital } = tokens[i];
      const called = Boolean(first && capital && (first.words.has(word) || first.sounds.has(soundOf(word))));
      const parts = names.get(word)?.find((p) => runs(i, p)) || (called ? [word] : null);
      if (!parts) continue;
      const [before, after] = [tokens[i - 1], tokens[i + 1]];
      // Recorders write a word twice when someone starts over: "Riley Riley's back already".
      const other = (t: Token | undefined) => mayBeName(t) && t!.word !== word;
      // One word on its own, such as a company called "Juniper", isn't complete inside "Juniper Brooks".
      if (parts.length === 1 && ((other(before) && touch(before, tokens[i])) || (other(after) && touch(tokens[i], after)))) continue;
      for (let n = 0; n < parts.length; n++) kept.add(tokens[i + n].start);
      i += parts.length - 1;
    }
    return kept;
  };
}

/** Where a person's name seems to be, as [start, end) in the text, and the words in it. */
function findNames(text: string, knownIn: KnownFinder, first: FirstNames): Array<{ from: number; to: number; words: string[] }> {
  const tokens = tokensOf(text);
  const known = knownIn(tokens, text, first);
  const caps = tokens.filter((t) => t.capital).length;
  // Where most words have capitals, such as "Trellis Removal", a capital says nothing: ask for a given name too.
  const titled = tokens.length > 0 && caps / tokens.length > 0.6;
  const found: Array<{ from: number; to: number; words: string[] }> = [];
  let run: Token[] = [];
  const close = () => {
    const [head] = run;
    // "Scheduled Dana Reed": the verb that starts a sentence isn't part of the name.
    const greeted = Boolean(head?.first) && SPOKEN.has(head.word);
    if (head?.first && !GIVEN.has(head.word) && (greeted || STARTERS.has(head.word) || (run.length !== 2 && !titled) || /(ed|ing)$/.test(head.word))) run = run.slice(1);
    const names = run.filter((t) => t.word.length > 1);
    if ((names.length >= 2 && (!titled || GIVEN.has(names[0].word))) || (greeted && names.length === 1 && GIVEN.has(names[0].word))) {
      const last = run[run.length - 1];
      found.push({ from: run[0].start, to: last.start + last.text.replace(/['’]s?$|\.$/, '').length, words: names.map((t) => t.word) });
    }
    run = [];
  };
  for (const t of tokens) {
    const prior = run[run.length - 1];
    // Words of one name have only a space between them.
    if (prior && (t.first || !/^\s+$/.test(text.slice(prior.start + prior.text.length, t.start)))) close();
    if (!t.capital || NOT_A_PERSON.has(t.word) || known.has(t.start) || (STARTERS.has(t.word) && !t.first)) {
      // A business: "Dana Reed Plumbing" keeps its name.
      if (t.capital && NOT_A_PERSON.has(t.word) && run.length) run = [];
      close();
      continue;
    }
    run.push(t);
  }
  close();
  return found;
}

/**
 * Whether a first name on its own is left, such as "met with Dana". The rules can't tell whose it is, so a person should look.
 * A director's or the manager's first name doesn't count: minutes use those on every page, and a warning everywhere warns of nothing.
 */
export function mayName(text: string, known: string[] = []): boolean {
  const usual = new Set(known.flatMap((k) => k.split(/[^\p{L}'’-]+/u)).map(bare));
  return tokensOf(text).some((t) => t.capital && !t.first && GIVEN.has(t.word) && !NOT_A_PERSON.has(t.word) && !usual.has(t.word));
}

/** Words just before or after a name that make it an owner's: "our neighbor Dana Morgan", "Dana Morgan at 4 Orchard Lane". */
const OWNER = String.raw`(?:(?:home|unit |town ?home )?owners?|residents?|neighbou?rs?|tenants?|renters?|seller|buyer)`;
const OWNER_BEFORE = new RegExp(String.raw`(?:\b${OWNER}\b[,:]?(?: (?:is|was|named|called|name is))?|\b(?:mr|mrs|ms|miss|dr)\.?) $`, 'i');
const OWNER_AFTER = new RegExp(String.raw`^(?:['’]s\b)?,?\s+(?:(?:who|that)\s+)?(?:(?:is|was)\s+)?(?:(?:an?|the|our|one of the)\s+)?(?:${OWNER}\b|owns\b|lives\b|rents\b|(?:at|of|from|in|over at|over on)\s+\[address removed\]|['’]?s?\s*(?:house|home|unit|townhome|cottage|yard|fence|account)\b)`, 'i');

/** Takes names and addresses out of each of several texts. A name found in one is taken out of all, given name alone included. */
export function cleanTexts(texts: string[], { known = [], spoken = false }: CleanOptions = {}): CleanText[] {
  const knownIn = knownFinder(known);
  const first = firstNamesOf(known);
  const counts = texts.map(() => 0);
  const contact = (i: number) => () => ((counts[i] += 1), CONTACT_REMOVED);
  let out = texts.map((t, i) => takeAddresses((spoken ? t.replace(SPOKEN_NUMBER, contact(i)) : t).replace(CONTACT, contact(i)), () => (counts[i] += 1)));
  const people = new Set<string>();
  const unsure = texts.map(() => false);
  out = out.map((t, i) => {
    let next = '';
    let at = 0;
    for (const n of findNames(t, knownIn, first)) {
      next += t.slice(at, n.from) + NAME_REMOVED;
      at = n.to;
      counts[i] += 1;
      // Spoken, two directors' names with nothing between them, "Riley Morgan", are most likely the two of them, unless
      // the words around them speak of an owner. Taking both names out everywhere would lose who said what.
      if (spoken && n.words.every((w) => first.words.has(w) || first.sounds.has(soundOf(w))) && !OWNER_BEFORE.test(t.slice(0, n.from)) && !OWNER_AFTER.test(t.slice(n.to))) {
        unsure[i] = true;
        continue;
      }
      for (const w of n.words) people.add(w);
    }
    return next + t.slice(at);
  });
  if (people.size) {
    out = out.map((t, i) => {
      const tokens = tokensOf(t);
      const kept = knownIn(tokens, t);
      let next = '';
      let at = 0;
      for (const w of tokens) {
        if (!/^\p{Lu}[\p{L}'’-]/u.test(w.text) || !people.has(w.word) || NOT_A_PERSON.has(w.word) || kept.has(w.start)) continue;
        next += t.slice(at, w.start) + NAME_REMOVED + (/['’]s?$/.exec(w.text)?.[0] || '');
        at = w.start + w.text.length;
        counts[i] += 1;
      }
      return next + t.slice(at);
    });
  }
  return out.map((text, i) => ({ text, removed: counts[i], hold: counts[i] > 0 && ACCOUNT_MATTER.test(text), unsure: unsure[i] }));
}
