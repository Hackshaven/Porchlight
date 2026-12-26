// The words on neighbor cards and in Lend a hand: what people can pick, how search finds them, and what
// the app turns away by itself (docs/neighbors.md). Nothing here reads the database.

/** Things to enjoy that everyone can pick. */
export const ENJOY = ['Gardening', 'Birding', 'Trails', 'Bikes', 'Dogs', 'Cooking', 'Baking', 'Board games', 'Music', 'Books', 'Making things', 'Stargazing'];
/** More of them, offered to someone who types their own. */
export const MORE = ['Camping', 'Canning', 'Chess', 'Crosswords', 'Knitting', 'Old films', 'Photography', 'Quilting', 'Running', 'Sourdough'];
/** How many of their own words a card holds, and how long each can be. */
export const OWN_MOST = 5;
export const OWN_MAX = 24;

/** The buttons above the cards. A word belongs to one when it starts with any of these. */
const GROUPS: Record<string, { name: string; starts: string[] }> = {
  gardening: { name: 'Gardening', starts: ['garden', 'plant', 'seed', 'flower', 'compost', 'tomato', 'vegetable'] },
  outdoors: { name: 'Outdoors', starts: ['bird', 'trail', 'hik', 'bike', 'biking', 'cycl', 'stargaz', 'astronom', 'camp', 'runn', 'fish', 'ski', 'climb', 'walk', 'pickleball', 'tennis', 'golf'] },
  cooking: { name: 'Cooking', starts: ['cook', 'baking', 'bread', 'sourdough', 'barbecue', 'bbq', 'grill', 'canning', 'brew'] },
  making: { name: 'Making things', starts: ['making', 'quilt', 'knit', 'crochet', 'sew', 'wood', 'photo', 'paint', 'draw', 'pottery', 'craft'] },
  music: { name: 'Music and games', starts: ['music', 'piano', 'guitar', 'banjo', 'singing', 'choir', 'game', 'chess', 'puzzle', 'crossword'] },
  dogs: { name: 'Dogs', starts: ['dog', 'pupp'] },
};
export const GROUP_IDS = Object.keys(GROUPS);
export const groupName = (id: string): string => GROUPS[id].name;

/** Words as search compares them: lowercase, without accents or punctuation. */
export function plainWords(text: string): string[] {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export function inGroup(id: string, texts: string[]): boolean {
  const have = plainWords(texts.join(' '));
  return GROUPS[id].starts.some((s) => have.some((w) => w.startsWith(s)));
}

/** Different words for one thing, as the word a card is most likely to have. */
const SAME: Record<string, string> = {
  hike: 'trail', hikes: 'trail', hiking: 'trail', movie: 'film', movies: 'film', cycling: 'bike', biking: 'bike', bicycle: 'bike', bicycles: 'bike',
  puppy: 'dog', puppies: 'dog', kitten: 'cat', kittens: 'cat', astronomy: 'stargazing', reading: 'book', bbq: 'barbecue',
};

/** Whether every word someone searched for is in these texts, whole or in part. */
export function finds(query: string, texts: string[]): boolean {
  const have = plainWords(texts.join(' '));
  return plainWords(query).every((word) => {
    // The word itself, or the one a card would have in its place.
    return [word, SAME[word]].some((w) => {
      if (!w) return false;
      const stem = w.length > 3 ? w.replace(/s$/, '') : w;
      // A short word only starts another one: "cat" shouldn't find "education".
      return have.some((h) => (stem.length > 3 ? h.includes(stem) : h.startsWith(stem)));
    });
  });
}

export const sameWord = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** "Gardening, board games, fly fishing". */
export const listed = (likes: string[]): string => capital(likes.map((l) => (ENJOY.concat(MORE).includes(l) ? l.toLowerCase() : l)).join(', '));

const STREET = 'street|st|lane|ln|row|court|ct|road|rd|drive|dr|way|circle|cir|avenue|ave|place|pl|boulevard|blvd|trail|trl|parkway|pkwy|terrace|ter|loop';
// "10 minute drive" and "2 mile trail" aren't addresses.
const ADDRESS = new RegExp(`\\b\\d{1,5}\\s+(?!(?:minutes?|miles?|hours?|days?|weeks?|months?|years?|foot|feet|long|short|great|good|best|favorite|people|or|to)\\b)[a-z]+\\s+(?:[a-z]+\\s+)?(?:${STREET})\\b`, 'i');
const AWAY = /\b(?:out of town|away (?:until|till|for|on|next|this)|(?:we|i)['’]?(?:re|m|ll be| are| am| will be) (?:away|gone|on vacation)|gone (?:until|till|for|from)|vacation (?:dates|from|until|next|this))\b/i;

/**
 * Something that would tell strangers how to reach someone, where they live or when nobody is home. On a
 * card or a post it has to come out. In a message to one neighbor it's a reminder, and they decide.
 */
export function tooMuch(text: string): string {
  if (/\S+@\S+\.\w/.test(text)) return 'That looks like an email address. Neighbors can write to you here, so you can leave it out.';
  // "1995-1998" is a pair of years.
  if (/(?:\d[\s().-]*){7,}/.test(text.replace(/\b(?:19|20)\d\d\s*[-–]\s*(?:19|20)\d\d\b/g, ''))) return 'That looks like a phone number. Neighbors can write to you here, so you can leave it out.';
  if (ADDRESS.test(text)) return 'That looks like a street address. Your street is enough, and you can pick it on your card.';
  if (AWAY.test(text)) return "This may tell people when your home is empty. It's safest to leave that out, and to say it only to the neighbor who answers.";
  return '';
}

const SELLING = /https?:|www\.|\.(?:com|net|org)\b|\bfor sale\b|\bselling\b|\bdiscounts?\b|\bfree (?:quotes?|estimates?)\b|\$\s?\d/i;
const UNKIND = /\b(?:idiots?|idiotic|stupid|morons?|losers?|jerks?|dumb|hate|hates|hating|hated|crap\w*|shit\w*|bullshit|fuck\w*|bitch\w*|assholes?|bastards?|sluts?|whores?|retards?|retarded|pervs?|perverts?)\b/i;

/** Whether a text has one of these words or phrases in it, as whole words. */
export function hasPhrase(text: string, phrases: string[]): boolean {
  const have = ` ${plainWords(text).join(' ')} `;
  return phrases.some((p) => {
    const words = plainWords(p).join(' ');
    return Boolean(words) && have.includes(` ${words} `);
  });
}

/** Why something can't go on a card or in a post, or ''. `blocked` are the words someone checking turned away. */
export function stops(text: string, blocked: string[]): string {
  const contact = tooMuch(text);
  if (contact) return contact;
  if (SELLING.test(text)) return "This isn't for selling things or for links. What you enjoy, or a hand you can lend, is plenty.";
  if (UNKIND.test(text) || hasPhrase(text, blocked)) return "We can't put that up. Please try different words.";
  return '';
}

/** Whether a post is about something the association may look after. */
export const mayBeOurs = (text: string): boolean => /\b(?:gutters?|downspouts?|roof|shingles?|fences?|sidewalks?|sprinklers?|siding|mailbox(?:es)?)\b/i.test(text);
