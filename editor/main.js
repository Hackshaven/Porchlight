// Turns the text boxes that take formatted text into an editor with buttons, so that nobody has to
// know the marks it's kept with (docs/editor.md). The box stays in the form and always holds the
// text as it will be saved. Without this script it's a plain box, and everything still works.

import { autoJoin, baseKeymap, chainCommands, setBlockType, splitBlockAs, toggleMark } from 'prosemirror-commands';
import { history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice } from 'prosemirror-model';
import { liftListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, NodeSelection, Plugin, TextSelection } from 'prosemirror-state';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, goToNextCell, isInTable, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import base from 'prosemirror-view/style/prosemirror.css';
import { blocksOf, linesOf } from '../src/markdown.ts';
import css from './editor.css';
import { isNote, KINDS, linkTo } from './text.ts';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** An element with its attributes and what's in it. */
function el(name, attrs = {}, ...inside) {
  const node = document.createElement(name);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...inside.filter((x) => x != null));
  return node;
}

const ICONS = {
  Bullets: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  Numbers: 'M10 6h10M10 12h10M10 18h10M4 4.5l1.5-.5v4M3.5 14.2c.3-1.6 2.7-1.4 2.4.1-.2.9-2.4 2.2-2.4 2.7H6',
  Link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5',
  Undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
  Redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// ---- What the buttons and keys do

/** The list the cursor is in, and where it starts. */
function listAt({ $from }) {
  for (let d = $from.depth; d > 0; d--) if (/_list$/.test($from.node(d).type.name)) return { node: $from.node(d), pos: $from.before(d) };
  return null;
}
const inTable = (state) => Boolean(state.schema.nodes.table) && isInTable(state);
const sameList = (a, b) => a.type === b.type && /_list$/.test(a.type.name);

/** Out of a list, or out of a heading, to a plain paragraph. */
const plain = (state, dispatch) => {
  const { list_item: item, paragraph } = state.schema.nodes;
  return listAt(state.selection) ? liftListItem(item)(state, dispatch) : setBlockType(paragraph)(state, dispatch);
};

const toggleList = (name) => (state, dispatch, view) => {
  const type = state.schema.nodes[name];
  const list = listAt(state.selection);
  if (inTable(state)) return false;
  if (list?.node.type === type) return plain(state, dispatch);
  if (list) {
    dispatch?.(state.tr.setNodeMarkup(list.pos, type).scrollIntoView());
    return true;
  }
  if (state.selection.$from.parent.type.name === 'heading') {
    if (!dispatch) return true;
    plain(state, dispatch);
    state = view.state;
  }
  return autoJoin(wrapInList(type), sameList)(state, dispatch);
};

const toggleHeading = (state, dispatch, view) => {
  const { heading } = state.schema.nodes;
  if (inTable(state)) return false;
  if (state.selection.$from.parent.type === heading) return plain(state, dispatch);
  if (!dispatch) return true;
  while (listAt(view.state.selection) && plain(view.state, dispatch));
  return setBlockType(heading)(view.state, dispatch);
};

const addTable = (state, dispatch) => {
  const { table, table_row: row, table_cell: cell } = state.schema.nodes;
  if (inTable(state) || listAt(state.selection)) return false;
  if (dispatch) {
    const cells = () => row.create(null, [cell.createAndFill(), cell.createAndFill()]);
    const { $from } = state.selection;
    const empty = !$from.parent.content.size;
    const at = empty ? $from.before() : $from.after();
    const tr = state.tr.replaceWith(at, empty ? $from.after() : at, table.create(null, [cells(), cells()]));
    dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).scrollIntoView());
  }
  return true;
};

/** To the cell below, and a new row after the last one. */
const cellBelow = (state, dispatch, view) => {
  if (!inTable(state)) return false;
  const { $from } = state.selection;
  let d = $from.depth;
  while (d && $from.node(d).type.name !== 'table_row') d--;
  if (!d || !dispatch) return Boolean(d);
  const column = $from.index(d);
  const start = $from.before(d);
  if ($from.index(d - 1) === $from.node(d - 1).childCount - 1) addRowAfter(state, dispatch);
  const { doc, tr } = view.state;
  const below = start + doc.nodeAt(start).nodeSize;
  let at = below + 1;
  const row = doc.nodeAt(below);
  for (let i = 0; i < Math.min(column, row.childCount - 1); i++) at += row.child(i).nodeSize;
  dispatch(tr.setSelection(TextSelection.near(doc.resolve(at + 1))).scrollIntoView());
  return true;
};

/** Takes out a row or a column, and stays in the table if there's any left. */
const cutFrom = (command) => (state, dispatch, view) => {
  const { $from } = state.selection;
  let d = $from.depth;
  while (d && $from.node(d).type.name !== 'table') d--;
  const at = $from.before(d);
  command(state, dispatch);
  const { doc, tr } = view.state;
  if (!inTable(view.state) && doc.nodeAt(at)?.type.name === 'table') dispatch(tr.setSelection(TextSelection.near(doc.resolve(at + doc.nodeAt(at).nodeSize), -1)));
};

const atStart = ({ selection }) => selection.empty && selection.$from.parentOffset === 0;

/** The link around the cursor: its address and where it starts and ends. */
function linkAt(state) {
  const type = state.schema.marks.link;
  const { $from, from, to } = state.selection;
  if (!type) return null;
  const mark = type.isInSet($from.marks()) || type.isInSet($from.nodeAfter?.marks || []);
  if (!mark) return null;
  let found = null;
  $from.parent.forEach((n, offset) => {
    if (!mark.isInSet(n.marks)) return;
    const start = $from.start() + offset;
    if (found && found.to === start) found.to = start + n.nodeSize;
    else if (!found || found.to < from) found = { href: mark.attrs.href, from: start, to: start + n.nodeSize };
  });
  return found && found.from <= from && to <= found.to ? found : null;
}

// ---- What each kind of text has

const KEY = MAC ? '⌘' : 'Ctrl+';
const undoButtons = [
  { name: 'Undo', icon: true, small: true, title: `Undo (${KEY}Z)`, run: undo, can: (s) => undoDepth(s) > 0 },
  { name: 'Redo', icon: true, small: true, title: 'Redo', run: redo, can: (s) => redoDepth(s) > 0, extra: true },
];
const mark = (name, type, key) => ({
  name, title: `${name} (${KEY}${key})`, face: name[0], look: type,
  run: (s, d) => toggleMark(s.schema.marks[type])(s, d),
  on: (s) => (s.selection.empty ? s.schema.marks[type].isInSet(s.storedMarks || s.selection.$from.marks()) : s.doc.rangeHasMark(s.selection.from, s.selection.to, s.schema.marks[type])),
});
const line = (type, name) => ({
  name,
  run: (s, d) => setBlockType(s.schema.nodes[type])(s, d) || true,
  on: (s) => {
    let all = true;
    s.doc.nodesBetween(s.selection.from, s.selection.to, (n) => { if (n.isTextblock && n.type.name !== type) all = false; });
    return all;
  },
});
const linkButton = { name: 'Link', icon: true, title: `Link (${KEY}K)`, link: true, on: (s) => Boolean(linkAt(s)) };

const listButtons = [
  { name: 'Bullets', icon: true, run: toggleList('bullet_list'), can: (s) => !inTable(s), on: (s) => listAt(s.selection)?.node.type.name === 'bullet_list' },
  { name: 'Numbers', icon: true, run: toggleList('ordered_list'), can: (s) => !inTable(s), on: (s) => listAt(s.selection)?.node.type.name === 'ordered_list' },
];

const SETUPS = {
  article: {
    buttons: [
      mark('Bold', 'strong', 'B'), mark('Italic', 'em', 'I'), linkButton,
      { name: 'Heading', run: toggleHeading, can: (s) => !inTable(s), on: (s) => s.selection.$from.parent.type.name === 'heading' },
      ...listButtons,
      { name: 'Table', run: addTable, can: (s) => addTable(s) },
    ],
  },
  message: { buttons: [mark('Bold', 'strong', 'B'), mark('Italic', 'em', 'I'), linkButton, ...listButtons] },
  links: { buttons: [linkButton] },
  minutes: {
    lines: true,
    buttons: [line('topic', 'Topic'), line('point', 'Point'), line('decision', 'Decision'), line('task', 'Task'), line('words', 'Text')],
    hints: { topic: 'The topic', point: 'What was discussed', decision: 'Motion to…, by…, second by… Passed, 3 to 0.', task: 'Who: what they will do' },
  },
  summary: {
    lines: true,
    buttons: [line('topic', 'Topic'), line('point', 'Point'), line('decision', 'To decide'), line('words', 'Text')],
    hints: { topic: 'The topic', point: 'What the packet says (p. 3)', decision: 'What the board has to decide (p. 3)' },
  },
};

const NEXT = { topic: 'point', decision: 'point' };

function keysFor(setup, schema, openLink) {
  const n = schema.nodes;
  const keys = {
    'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo,
    Backspace: undoInputRule,
  };
  if (setup.lines) {
    // A new line after a topic or a decision is a point. Enter on an empty line makes it plain.
    const split = splitBlockAs((node, atEnd) => ({ type: n[(atEnd && NEXT[node.type.name]) || node.type.name] }));
    const clear = (s, d) => s.selection.$from.parent.type !== n.words && setBlockType(n.words)(s, d);
    keys.Enter = chainCommands((s, d) => s.selection.empty && !s.selection.$from.parent.content.size && clear(s, d), split);
    keys.Backspace = chainCommands(undoInputRule, (s, d) => atStart(s) && clear(s, d));
  }
  if (n.list_item) {
    const out = (s, d) => Boolean(listAt(s.selection)) && plain(s, d);
    const empty = (s) => s.selection.empty && !s.selection.$from.parent.content.size;
    keys.Enter = chainCommands(cellBelow, (s, d) => empty(s) && out(s, d), splitListItem(n.list_item));
    keys.Backspace = chainCommands(undoInputRule, (s, d) => atStart(s) && !inTable(s) && (Boolean(listAt(s.selection)) || s.selection.$from.parent.type === n.heading) && plain(s, d));
    keys.Tab = goToNextCell(1);
    keys['Shift-Tab'] = goToNextCell(-1);
    keys['Mod-b'] = toggleMark(schema.marks.strong);
    keys['Mod-i'] = toggleMark(schema.marks.em);
  }
  if (schema.marks.link) keys['Mod-k'] = () => (openLink(), true);
  if (keys.Enter) keys['Shift-Enter'] = chainCommands(keys.Enter, baseKeymap.Enter);
  return keys;
}

/** Marks someone types anyway, turned into what they stand for. */
function rulesFor(setup, schema) {
  const { nodes: n, marks: m } = schema;
  /** Typed marks, such as **these**, go once the last one is typed, and what's between them gets the look. */
  const styled = (pattern, marks, type) => new InputRule(pattern, (state, [, before, words], start, end) => {
    const from = start + before.length;
    return state.tr.delete(end - (marks - 1), end).delete(from, from + marks).addMark(from, from + words.length, type.create()).removeStoredMark(type);
  });
  const rules = [];
  if (setup.lines) {
    const kinds = { '#': 'topic', '-': 'point', '*': 'point', '•': 'point', '!': 'decision', '>': 'task' };
    rules.push(new InputRule(/^([#!>*•-])\s$/, (state, [, typed], start, end) => (n[kinds[typed]] ? state.tr.delete(start, end).setBlockType(start, start, n[kinds[typed]]) : null)));
    rules.push(new InputRule(/\[check: [^\]]+\]$/, (state, [raw], start, end) => state.tr.replaceWith(start, end, n.chip.create({ raw }))));
  }
  if (n.list_item) {
    rules.push(
      ...(n.heading ? [textblockTypeInputRule(/^#{1,6}\s$/, n.heading)] : []),
      wrappingInputRule(/^[-*•]\s$/, n.bullet_list),
      // A list in an answer starts at 1. One in a message can go on from an earlier one.
      n.heading ? wrappingInputRule(/^1[.)]\s$/, n.ordered_list)
        : wrappingInputRule(/^(\d{1,3})[.)]\s$/, n.ordered_list, (m) => ({ start: Number(m[1]) }), (m, list) => list.childCount + list.attrs.start === Number(m[1])),
      styled(/(^|[\s(])\*\*([^*\s][^*]*)\*\*$/, 2, m.strong),
      styled(/(^|[\s(])\*([^*\s][^*]*)\*$/, 1, m.em),
    );
  }
  if (m.link) {
    rules.push(new InputRule(/\[([^\]]+)\]\(([^)\s]+)\)$/, (state, [, words, to], start, end) => {
      const href = linkTo(to);
      return href ? state.tr.replaceWith(start, end, schema.text(words, [m.link.create({ href })])) : null;
    }));
  }
  return inputRules({ rules });
}

/** Hints on empty lines, who has a task in bold, and the table the cursor is in. */
function helpers(setup) {
  return new Plugin({
    props: {
      decorations({ doc, selection }) {
        const out = [];
        doc.forEach((node, pos) => {
          const hint = setup.hints?.[node.type.name];
          if (hint && !node.content.size) out.push(Decoration.node(pos, pos + node.nodeSize, { class: 'ed-empty', 'data-hint': hint }));
          // Room under the table for its buttons, so they cover nothing.
          if (node.type.name === 'table' && selection.from > pos && selection.to < pos + node.nodeSize) out.push(Decoration.node(pos, pos + node.nodeSize, { class: 'ed-here' }));
          const who = node.type.name === 'task' && node.firstChild?.isText && /^[^:]{2,60}:(?=\s)/.exec(node.firstChild.text);
          if (who) out.push(Decoration.inline(pos + 1, pos + 1 + who[0].length, { class: 'ed-who' }));
        });
        return DecorationSet.create(doc, out);
      },
    },
    // A table at the end needs a line after it to get out to.
    appendTransaction(_, before, { doc, tr, schema }) {
      return doc.lastChild.type.name === 'table' && !doc.eq(before.doc) ? tr.insert(doc.content.size, schema.nodes.paragraph.create()) : null;
    },
  });
}

// ---- The editor

let count = 0;

function editorFor(box) {
  const format = box.dataset.editor;
  const kind = KINDS[format];
  const setup = SETUPS[format];
  const { schema } = kind;
  const id = `ed-${++count}`;
  const label = document.querySelector(`label[for="${CSS.escape(box.id)}"]`);
  if (label && !label.id) label.id = `${id}-label`;
  const field = box.parentElement;
  const needed = box.required;
  const height = getComputedStyle(box).minHeight;
  let opened;
  let linking = false;
  /** The words the link form is about, and where they are now. */
  let target = null;

  const bar = el('div', { class: 'ed-bar', role: 'group', 'aria-label': setup.lines ? 'What this line is' : 'How the words look' });
  const pop = el('div', { class: 'ed-pop', role: 'group', hidden: true });
  const page = el('div', { class: 'ed-page' });
  const status = el('p', { class: 'ed-status', role: 'status' });
  const swap = el('button', { type: 'button', class: 'ed-swap', onclick: () => usePlain(box.hidden) }, 'Edit as plain text');
  const whole = el('div', { class: `ed ed-${format}` }, bar, page);
  page.append(pop);

  // ---- The buttons

  // A press keeps the cursor where it was, so what's selected stays selected.
  const press = (name, run, attrs = {}, ...face) => el('button', { type: 'button', ...attrs, onmousedown: (ev) => ev.preventDefault(), onclick: run }, ...(face.length ? face : [name]));
  const buttons = [...setup.buttons, ...undoButtons].map((b) => {
    const run = () => {
      if (b.link) return openLink();
      if (!b.can || b.can(view.state)) b.run(view.state, view.dispatch, view);
      view.focus();
    };
    const face = b.small ? [icon(b.name)] : b.icon ? [icon(b.name), el('span', {}, b.name)] : b.look ? [el(b.look, { 'aria-hidden': 'true' }, b.face), el('span', { class: 'sr' }, b.name)] : [b.name];
    const node = press(b.name, run, { title: b.title, class: [b.icon && 'ed-icon', b.extra && 'ed-extra'].filter(Boolean).join(' ') || null, 'aria-label': b.icon ? b.name : null, 'aria-pressed': b.on ? 'false' : null }, ...face);
    return { ...b, node };
  });
  if (setup.lines) bar.append(el('span', { class: 'ed-caption', 'aria-hidden': 'true' }, 'This line is:'));
  bar.append(...buttons.map((b) => b.node));

  function showButtons(state) {
    for (const b of buttons) {
      if (b.on) b.node.setAttribute('aria-pressed', String(Boolean(b.on(state))));
      if (b.can) b.node.setAttribute('aria-disabled', String(!b.can(state)));
    }
  }

  // ---- The small panel by the words: a link, a note to check, or a table's rows

  let shown = '';
  function showPop(state) {
    if (linking) return;
    const note = state.selection instanceof NodeSelection && state.selection.node.type.name === 'chip' ? state.selection.node : null;
    const link = note ? null : linkAt(state);
    const act = (command) => () => {
      command(view.state, view.dispatch, view);
      view.focus();
    };
    const key = note ? note.attrs.raw : link ? `link ${link.href}` : inTable(state) ? 'table' : '';
    if (key !== shown) {
      shown = key;
      if (note) {
        const out = isNote(note) ? "It's checked: take out this note" : 'Take it out';
        pop.setAttribute('aria-label', 'This note');
        pop.replaceChildren(
          el('p', {}, isNote(note) ? el('strong', {}, `To check: ${note.attrs.raw.slice(8, -1)}. `) : 'Where to listen in the recording. ', isNote(note) ? "Fix the line if it's wrong." : "It doesn't show in the finished minutes."),
          press(out, act((s, d) => d(s.tr.deleteSelection().scrollIntoView()))),
        );
      } else if (link) {
        pop.setAttribute('aria-label', 'This link');
        pop.replaceChildren(el('p', {}, 'Goes to ', el('strong', {}, link.href)), press('Change', openLink), press('Remove link', removeLink));
      } else if (key) {
        pop.setAttribute('aria-label', 'This table');
        pop.replaceChildren(press('Add row', act(addRowAfter)), press('Add column', act(addColumnAfter)), press('Remove row', act(cutFrom(deleteRow))), press('Remove column', act(cutFrom(deleteColumn))), press('Remove table', act(deleteTable)));
      }
    }
    pop.hidden = !key;
    pop.classList.toggle('ed-wide', key === 'table');
    if (key) placePop(state);
  }

  /** Under the line the cursor is in, or under the whole table. */
  function placePop(state) {
    const { $from, to } = state.selection;
    let bottom;
    if (inTable(state) && shown === 'table') {
      let d = $from.depth;
      while ($from.node(d).type.name !== 'table') d--;
      bottom = view.nodeDOM($from.before(d)).getBoundingClientRect().bottom;
    } else bottom = view.coordsAtPos(to, -1).bottom;
    page.style.setProperty('--pop', `${pop.offsetHeight}px`);
    const frame = page.getBoundingClientRect();
    const left = view.coordsAtPos(state.selection.from).left - frame.left;
    pop.style.top = `${bottom - frame.top + 6}px`;
    pop.style.left = `${Math.max(8, Math.min(left, frame.width - pop.offsetWidth - 8))}px`;
  }

  function closeLink(focus = true) {
    linking = false;
    target = null;
    shown = '';
    showPop(view.state);
    if (focus) view.focus();
  }

  /** The text changed with the link form open: the form stays with its words, or closes if they changed. */
  function follow(tr) {
    const [from, to] = [tr.mapping.map(target.from, 1), tr.mapping.map(target.to, -1)];
    if (from <= to && view.state.doc.textBetween(from, to) === target.words) target = { ...target, from, to };
    else closeLink(false);
  }

  function removeLink() {
    const link = target || linkAt(view.state);
    target = null;
    if (link) view.dispatch(view.state.tr.removeMark(link.from, link.to, schema.marks.link));
    closeLink();
  }

  function openLink() {
    const { state } = view;
    const link = linkAt(state);
    const { from, to } = link || state.selection;
    if (!state.doc.resolve(from).sameParent(state.doc.resolve(to))) {
      status.textContent = 'Select words in one paragraph to make them a link.';
      return;
    }
    const words = state.doc.textBetween(from, to);
    const problem = el('p', { class: 'ed-problem', id: `${id}-problem`, role: 'alert' });
    // They have no names, so they're never sent with the form.
    const input = (name, value, attrs = {}) => el('input', { type: 'text', id: `${id}-${name}`, autocomplete: 'off', onkeydown: keys, ...attrs, value });
    const text = input('words', words);
    const address = input('to', link?.href || '', { inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', 'aria-describedby': `${id}-problem` });
    function keys(ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        save();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        closeLink();
      }
    }
    function save() {
      const href = linkTo(address.value);
      const typed = text.value.replace(/\s+/g, ' ').trim() || address.value.trim();
      if (!href) {
        problem.textContent = /^http:/i.test(address.value.trim()) ? 'Pages here only link to addresses that start with https://.' : 'Write a web address, an email address, a phone number, or a page here such as /library.';
        address.focus();
        return;
      }
      const { tr } = view.state;
      const type = schema.marks.link;
      const { from, to } = target;
      target = null;
      if (typed === words) tr.removeMark(from, to, type).addMark(from, to, type.create({ href }));
      else tr.replaceWith(from, to, schema.text(typed, type.create({ href }).addToSet(type.removeFromSet(view.state.doc.resolve(from).marks()))));
      const end = from + (typed === words ? to - from : typed.length);
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).removeStoredMark(type).scrollIntoView());
      closeLink();
      pop.hidden = true;
    }
    linking = true;
    target = { from, to, words };
    pop.classList.remove('ed-wide');
    pop.setAttribute('aria-label', link ? 'Change the link' : 'Add a link');
    pop.replaceChildren(
      el('div', {}, el('label', { for: text.id }, 'Words to show'), text),
      el('div', {}, el('label', { for: address.id }, 'Goes to'), address),
      problem,
      el('button', { type: 'button', class: 'ed-main', onclick: save }, link ? 'Save the link' : 'Add the link'),
      ...(link ? [el('button', { type: 'button', onclick: removeLink }, 'Remove link')] : []),
      el('button', { type: 'button', onclick: () => closeLink() }, 'Cancel'),
    );
    pop.hidden = false;
    placePop(state);
    (words ? address : text).focus();
  }

  // ---- Pasting

  /** Text from somewhere else, as pieces of this document. Its marks count, and in an answer each line is its own paragraph and each heading goes under the question. */
  function pasted(text) {
    if (format !== 'article') return kind.read(text);
    const lines = linesOf(text);
    return kind.read(blocksOf(lines).map((b) => (b.kind === 'heading' ? `#### ${b.text}` : lines.slice(b.from, b.to).join(b.kind === 'text' ? '\n\n' : '\n'))).join('\n\n'));
  }
  function handlePaste(_, ev) {
    const text = ev.clipboardData?.getData('text/plain') || '';
    const html = ev.clipboardData?.getData('text/html') || '';
    // What was copied from an editor like this one, or from a page or a document, keeps its look.
    if (!text.trim() || html.includes('data-pm-slice')) return false;
    if (html && !/<pre[\s>]/i.test(html) && !(setup.lines && /^\s*[#!>*•-]\s*\S/m.test(text))) return false;
    const doc = pasted(text);
    const { tr, selection } = view.state;
    const only = doc.childCount === 1 && doc.firstChild.isTextblock ? doc.firstChild : null;
    if (only && (selection.$from.parent.content.size || only.type === schema.topNodeType.contentMatch.defaultType)) {
      // A few words go in where the cursor is, with the spaces around them.
      const space = (at) => Fragment.from(at.test(text) ? schema.text(' ') : null);
      tr.replaceSelection(new Slice(space(/^[^\S\n]/).append(only.content).append(space(/[^\S\n]$/)), 0, 0));
    }
    else tr.replaceSelection(Slice.maxOpen(doc.content));
    view.dispatch(tr.scrollIntoView().setMeta('paste', true));
    return true;
  }
  /** A line break starts a new paragraph, as Enter does. Inside a list, a table or a heading, and where each line has a kind, it's a space. */
  const splitLines = (html) => {
    const { body } = new DOMParser().parseFromString(html, 'text/html');
    for (const br of body.querySelectorAll('br')) {
      const p = br.closest('p');
      if (setup.lines || br.closest('li, td, th, h1, h2, h3, h4, h5, h6')) br.replaceWith(' ');
      else if (p) {
        const range = document.createRange();
        range.setStart(p, 0);
        range.setEndBefore(br);
        const line = p.cloneNode(false);
        line.append(range.extractContents());
        if (line.textContent.trim()) p.before(line);
        br.remove();
        if (!p.textContent.trim()) p.remove();
      } else br.replaceWith(el('div'));
    }
    return body.innerHTML;
  };
  const tidyHtml = (html) => {
    let spaced = /<br\b/i.test(html) ? splitLines(html) : html;
    // Where there are no tables, each row comes in as a line.
    if (!schema.nodes.table) spaced = spaced.replace(/<\/?(?:table|thead|tbody|tfoot)\b[^>]*>/gi, '').replace(/<(\/?)tr\b[^>]*>/gi, '<$1div>').replace(/<t[dh]\b[^>]*>/gi, '').replace(/<\/t[dh]>/gi, ' ');
    return setup.lines ? spaced.replace(/(<li\b[^>]*>)\s*<p\b[^>]*>/gi, '$1').replace(/<\/p>\s*<\/li>/gi, '</li>') : spaced;
  };

  // ---- The document

  const stateOf = (doc) => EditorState.create({
    doc,
    plugins: [
      history(), rulesFor(setup, schema), keymap(keysFor(setup, schema, () => openLink())), keymap(baseKeymap), helpers(setup),
      ...(schema.nodes.table ? [tableEditing()] : []),
    ],
  });
  /** The text in the box, as a document that can be typed after. */
  function open() {
    opened = kind.open(box.value);
    const state = stateOf(opened.doc);
    return opened.doc.lastChild.type.name === 'table' ? state.apply(state.tr.insert(state.doc.content.size, schema.nodes.paragraph.create()).setMeta('addToHistory', false)) : state;
  }

  const view = new EditorView({ mount: el('div') }, {
    state: open(),
    attributes: { role: 'textbox', 'aria-multiline': 'true', ...(label ? { 'aria-labelledby': label.id } : {}), class: 'ed-text', style: `min-height:${height}` },
    transformPastedHTML: tidyHtml,
    handlePaste,
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged) {
        if (target) follow(tr);
        box.value = opened.write(view.state.doc);
        showLength();
      }
      showButtons(view.state);
      showPop(view.state);
    },
  });
  page.prepend(view.dom);

  function showLength() {
    const over = box.maxLength > 0 ? box.value.length - box.maxLength : 0;
    status.textContent = over > 0 ? `This is ${over.toLocaleString('en-US')} character${over === 1 ? '' : 's'} too long to save. Shorten it first.` : '';
    status.classList.toggle('ed-problem', over > 0);
    return over > 0;
  }

  /** Once someone leaves, the text shows as it will be read back, such as an address that becomes a link. */
  function settle() {
    const { doc } = view.state;
    const links = (d) => {
      let n = 0;
      d.descendants((x) => { if (x.marks.some((m) => m.type.name === 'link')) n++; });
      return n;
    };
    const now = kind.read(box.value);
    if (kind.look(now) !== kind.look(doc) || links(now) !== links(doc)) view.dispatch(view.state.tr.replaceWith(0, doc.content.size, now.content));
  }
  whole.addEventListener('focusout', (ev) => {
    if (whole.contains(ev.relatedTarget)) return;
    if (linking) closeLink(false);
    settle();
    pop.hidden = true;
  });
  view.dom.addEventListener('focus', () => showPop(view.state));
  label?.addEventListener('click', () => { if (box.hidden) view.focus(); });

  box.form?.addEventListener('submit', (ev) => {
    if (!box.hidden) return;
    const empty = needed && !box.value.trim();
    if (empty) status.textContent = 'Write something here first.';
    if (empty || showLength()) {
      ev.preventDefault();
      view.focus();
      status.scrollIntoView({ block: 'nearest' });
    }
  });

  /** Between the editor and the plain box. */
  function usePlain(on) {
    if (!on) view.updateState(open());
    box.hidden = !on;
    // A box that can't be seen can't ask to be filled in, so the editor asks.
    box.required = on && needed;
    whole.hidden = on;
    status.textContent = '';
    swap.textContent = on ? 'Use the editor with buttons' : 'Edit as plain text';
    for (const n of field.querySelectorAll('[data-plain]')) n.hidden = !on;
    for (const n of field.querySelectorAll('[data-visual]')) n.hidden = on;
    if (!on) showButtons(view.state);
  }

  box.after(whole, el('div', { class: 'ed-foot' }, status, swap));
  usePlain(false);
}

const boxes = [...document.querySelectorAll('textarea[data-editor]')].filter((b) => Object.hasOwn(SETUPS, b.dataset.editor));
if (boxes.length) document.head.append(el('style', {}, base, css));
for (const box of boxes) {
  try {
    editorFor(box);
  } catch (err) {
    // The plain box still works.
    box.hidden = false;
    console.error(err);
  }
}
