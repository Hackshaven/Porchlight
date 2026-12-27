// Works out a workbook's formulas the way a spreadsheet program does, for the few functions the site
// writes. Tests compare every answer with the one saved beside its formula. A division by zero, or
// arithmetic with text, is NaN, which only matters where an IF doesn't leave it out.

type Value = string | number | boolean | null;
type Grid = Value[][];
/** A sheet's cells by address: what's typed in, or a formula. */
export type Cells = Map<string, { value: string | number | null; formula?: string }>;

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|"((?:[^"]|"")*)"|(?:'([^']+)'!|([A-Za-z]\w*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?(?![\w(])|([A-Z]+)\(|(<=|>=|<>|[-+*/^=<>(),]))/y;

type Token = { n?: number; s?: string; sheet?: string; from?: string; to?: string; call?: string; op?: string };

function tokens(formula: string): Token[] {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  for (let at = 0; at < formula.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(formula);
    if (!m) throw new Error(`can't read ${formula.slice(at)} in ${formula}`);
    const [, n, s, quoted, bare, from, to, call, op] = m;
    out.push(n !== undefined ? { n: Number(n) } : s !== undefined ? { s: s.replaceAll('""', '"') } : from ? { sheet: quoted || bare, from, to } : call ? { call } : { op });
  }
  return out;
}

const place = (a: string) => {
  const [, letters, row] = /^\$?([A-Z]+)\$?(\d+)$/.exec(a)!;
  return [[...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, Number(row)];
};
const name = (column: number): string => (column >= 26 ? name(Math.floor(column / 26) - 1) : '') + String.fromCharCode(65 + (column % 26));

const number = (v: Value) => (typeof v === 'string' ? NaN : Number(v ?? 0));
/** Text counts as more than any number in a spreadsheet, which is never what the site means. */
const order = (v: Value) => {
  if (typeof v === 'string') throw new Error(`"${v}" is compared with a number`);
  return Number(v ?? 0);
};
/** Text and numbers are never the same, and an empty cell is the same as "" and as 0. */
const same = (a: Value, b: Value) => {
  const [x, y] = [a ?? (typeof b === 'string' ? '' : 0), b ?? (typeof a === 'string' ? '' : 0)];
  return typeof x === 'string' && typeof y === 'string' ? x.toLowerCase() === y.toLowerCase() : x === y;
};
/** Half goes away from zero, and a number a hair under a half counts as one. */
const round = (v: number, places: number) => Math.sign(v) * (Math.round(Math.abs(v) * 10 ** places + 1e-7) / 10 ** places);

export function calculator(sheets: Map<string, Cells>): (sheet: string, address: string) => Value {
  const done = new Map<string, Value>();
  const value = (sheet: string, address: string): Value => {
    const key = `${sheet}!${address}`;
    if (done.has(key)) return done.get(key)!;
    const cell = sheets.get(sheet)?.get(address);
    if (!sheets.has(sheet)) throw new Error(`no sheet ${sheet}`);
    const v = cell?.formula === undefined ? cell?.value ?? null : (work(sheet, cell.formula)[0][0] ?? 0);
    done.set(key, v);
    return v;
  };

  function work(sheet: string, formula: string): Grid {
    const list = tokens(formula);
    let at = 0;
    const next = (op: string) => list[at]?.op === op && Boolean(++at);
    const need = (op: string) => { if (!next(op)) throw new Error(`needs ${op} in ${formula}`); };
    /** Goes cell by cell. One cell beside many is used for each of them. */
    const each = (a: Grid, b: Grid, f: (x: Value, y: Value) => Value): Grid => {
      const [rows, columns] = [Math.max(a.length, b.length), Math.max(a[0].length, b[0].length)];
      const pick = (g: Grid, r: number, c: number) => {
        if ((g.length !== 1 && g.length !== rows) || (g[0].length !== 1 && g[0].length !== columns)) throw new Error(`#N/A (the ranges differ in ${formula})`);
        return g[g.length === 1 ? 0 : r][g[0].length === 1 ? 0 : c];
      };
      return Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => f(pick(a, r, c), pick(b, r, c))));
    };
    const one = (g: Grid) => { if (g.length !== 1 || g[0].length !== 1) throw new Error(`one cell is needed in ${formula}`); return g[0][0]; };
    const numbers = (g: Grid) => g.flat().filter((v): v is number => typeof v === 'number');

    function call(fn: string): Grid {
      const args: Grid[] = [];
      if (fn === 'IF') {
        const yes = one(compare());
        need(',');
        const [a, b] = [compare(), next(',') ? compare() : [[false]]];
        need(')');
        return yes ? a : b;
      }
      do args.push(compare()); while (next(','));
      need(')');
      const flat = () => args.flatMap(numbers);
      switch (fn) {
        case 'SUM': return [[flat().reduce((s, v) => s + v, 0)]];
        case 'COUNT': return [[flat().length]];
        case 'ABS': return [[Math.abs(number(one(args[0])))]];
        case 'ROUND': { const places = number(one(args[1])); return args[0].map((r) => r.map((v) => round(number(v), places))); }
        case 'AND': return [[args.every((a) => Boolean(one(a)))]];
        case 'OR': return [[args.some((a) => Boolean(one(a)))]];
        case 'SUMPRODUCT':
          if (args.some((a) => a.length !== args[0].length || a[0].length !== args[0][0].length)) throw new Error(`#VALUE! (the ranges differ in ${formula})`);
          // Text, TRUE and FALSE count as nothing.
          return [[args[0].flat().reduce<number>((s, _, i) => s + args.reduce((p, a) => { const v = a.flat()[i]; return p * (typeof v === 'number' ? v : 0); }, 1), 0)]];
        default: throw new Error(`no ${fn}`);
      }
    }
    function atom(): Grid {
      const t = list[at++];
      if (t?.n !== undefined) return [[t.n]];
      if (t?.s !== undefined) return [[t.s]];
      if (t?.call) return call(t.call);
      if (t?.op === '(') { const g = compare(); need(')'); return g; }
      if (t?.op === '-') return atom().map((r) => r.map((v) => -number(v)));
      if (!t?.from) throw new Error(`can't go on in ${formula}`);
      const [[c1, r1], [c2, r2]] = [place(t.from), place(t.to || t.from)];
      return Array.from({ length: r2 - r1 + 1 }, (_, r) => Array.from({ length: c2 - c1 + 1 }, (_, c) => value(t.sheet || sheet, `${name(c1 + c)}${r1 + r}`)));
    }
    const chain = (inner: () => Grid, ops: Record<string, (x: Value, y: Value) => Value>) => (): Grid => {
      let g = inner();
      for (let op = list[at]?.op; op && ops[op]; op = list[at]?.op) { at++; g = each(g, inner(), ops[op]); }
      return g;
    };
    const power = chain(atom, { '^': (x, y) => number(x) ** number(y) });
    const times = chain(power, { '*': (x, y) => number(x) * number(y), '/': (x, y) => (number(y) ? number(x) / number(y) : NaN) });
    const plus = chain(times, { '+': (x, y) => number(x) + number(y), '-': (x, y) => number(x) - number(y) });
    const compare: () => Grid = chain(plus, {
      '=': same, '<>': (x, y) => !same(x, y),
      '>': (x, y) => order(x) > order(y), '<': (x, y) => order(x) < order(y), '>=': (x, y) => order(x) >= order(y), '<=': (x, y) => order(x) <= order(y),
    });
    const out = compare();
    if (at < list.length) throw new Error(`more than expected in ${formula}`);
    return out;
  }
  return value;
}
