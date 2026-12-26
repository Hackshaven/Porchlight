// Is it plain? A rough check for words that someone reads on their first visit: short sentences, short
// words, and none of the office words that a person wouldn't say out loud. It can't tell if something is
// clear, so a person still has to read it.

/** Words to swap for a plainer one, and the plainer one. */
const OFFICE: Array<[RegExp, string]> = [
  [/\butili[sz]e/i, 'use'], [/\bleverage/i, 'use'], [/\bfacilitat/i, 'help'], [/\bcommence/i, 'start'], [/\bterminate/i, 'end'],
  [/\bprior to\b/i, 'before'], [/\bsubsequent/i, 'after'], [/\bin order to\b/i, 'to'], [/\badditional(ly)?\b/i, 'more, also'], [/\bregarding\b/i, 'about'],
  [/\bpursuant\b/i, 'under'], [/\bvia\b/i, 'by, through'], [/\be\.g\.|\bi\.e\.|\betc\b/i, 'such as'], [/\bauthenticat/i, 'sign in'], [/\bcredential/i, 'sign-in'],
  [/\bnavigate\b/i, 'go, open'], [/\bdashboard/i, 'page'], [/\bfunctionalit/i, 'what it does'], [/\bsubmit/i, 'send'], [/\bworkflow/i, 'steps'],
  [/\binterface/i, 'page'], [/\bmodif(y|ication)/i, 'change'], [/\bmaint(ain|enance)/i, 'look after'], [/\bensure/i, 'make sure'], [/\bassist(ance)?\b/i, 'help'],
  [/\bobtain/i, 'get'], [/\bindicate/i, 'show, say'], [/\brequire/i, 'need'], [/\bapproximate/i, 'about'], [/\bnumerous/i, 'many'],
  [/\bplease be advised\b/i, 'say it'], [/\bclick here\b/i, 'name the link'], [/\bsimply\b|\bjust\b|\beasily\b/i, 'leave it out'], [/\bthe user\b/i, 'you'], [/—/, 'two sentences'],
];

const words = (s: string) => s.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) ?? [];

function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return 1;
  const kept = w.replace(/(?:[^laeiouy]es|[^laeiouydt]ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  return Math.max(1, (kept.match(/[aeiouy]{1,2}/g) ?? []).length);
}

/** What someone reads: a line of Markdown without its marks. */
export const spoken = (md: string): string => md.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '');

export const sentences = (text: string): string[] => spoken(text).split(/(?<=[.!?])\s+/).filter((s) => words(s).length > 0);

/** The school grade it takes to read this, by the Flesch-Kincaid formula. */
export function grade(texts: string[]): number {
  const said = texts.flatMap(sentences);
  const all = said.flatMap(words);
  return 0.39 * (all.length / said.length) + 11.8 * (all.reduce((n, w) => n + syllables(w), 0) / all.length) - 15.59;
}

/** What to fix in a line, or nothing. */
export function notPlain(text: string, longest = 18): string[] {
  const long = sentences(text).filter((s) => words(s).length > longest).map((s) => `${words(s).length} words in one sentence: "${s}"`);
  const office = OFFICE.filter(([re]) => re.test(spoken(text))).map(([re, better]) => `"${re.exec(spoken(text))![0]}" could be "${better}"`);
  return [...long, ...office];
}
