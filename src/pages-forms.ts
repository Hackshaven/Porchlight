// Pages for the community pack's forms: filling one in, and the staff desk's side (starting a form
// from a template, the answers and the totals). A question that depends on an earlier answer is
// shown and hidden by CSS alone, and the printed page is the same form on paper.

import type { FormDef, FormField, OnlyWhen, Pack } from './types.ts';
import { escapeHtml as e, inline } from './markdown.ts';
import { layout } from './render.ts';
import { showDate } from './clocks.ts';
import { KINDS, URGENCIES, type Kind } from './requests.ts';
import {
  ABOUT_KEYS, ABOUT_MAX, answerText, asksSpot, editable, FORM_MAX, fieldOf, inputName, parseAnswers, perHome, plainWords, whoFor,
  type About, type AnswerRow, type LiveForm, type Total, type Typed,
} from './forms.ts';
import type { HomeRow } from './homes.ts';
import { AI_HELPS, answerList, atDesk, emergencyNote, fileField, problemsBox, stampText } from './pages-requests.ts';
import { SPOT_STYLE, spotField, spotScript } from './pages-spot.ts';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

const FORM_STYLE = `
.form-part{display:grid;gap:18px}
.form-part>h2{font-size:21px;margin:14px 0 0;padding-top:18px;border-top:1px solid var(--line)}
.form-part>p{margin:-8px 0 0}
.form-part legend .hint{margin-bottom:4px}
.picks{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:0 24px}
form.stack .radio.agree{align-items:flex-start;padding:10px 0}.radio.agree input{margin-top:2px}
.events .qa{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px 20px}.events .qa .long{grid-column:1/-1}
main section+section{margin-top:32px}form .form-part+.form-part,aside section+section{margin-top:0}
input[type=date],input.number{width:100%;max-width:240px;min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
.when{font-size:15px;color:var(--muted);margin:0 0 4px}
.onpaper{display:none}
main>.problems{max-width:720px}
@media print{
header.site,footer.site,.footer-sky,.pagehead .strip,.crumbs,.skip,.demobar,.noprint,form.fill button{display:none!important}
.onpaper{display:block}
body{background:#fff;font-size:11pt}main{padding:0}
.pagehead,.pagehead h1,.pagehead .intro{background:none;color:#000}.pagehead .wrap{padding-top:0;padding-bottom:8px}main .callout{padding:8px 0}
form.fill .form-part>*,form.fill .radio{break-inside:avoid}form.fill h2{break-after:avoid}
form.fill{zoom:.88}form.fill,form.fill .form-part{max-width:none;gap:10px}form.fill .about{grid-template-columns:1fr 1fr;gap:10px 24px}
form.fill .form-part>h2{font-size:14pt;margin:6px 0 0;padding-top:8px}form.fill .form-part>p{margin:0}
form.fill .radio,form.stack.fill .radio.agree{min-height:0;padding:2px 0}form.fill .picks{grid-template-columns:repeat(3,1fr)}
form.fill input:not([type=radio],[type=checkbox]){min-height:34px;padding:4px 8px}form.fill textarea{min-height:76px;height:76px}
}`;

/** On paper there's no list to open, so all of it is printed, unless a part is already picked. */
const PART_STYLE = '@media print{form.fill select:has(option[value=""]:checked),form.fill select:not(:has(option[value=""]:checked))+.onpaper{display:none}}';

const optionId = (field: { id: string }, i: number) => `${inputName(field)}-${i}`;

/** Hides what depends on an answer that isn't picked. Browsers that can't do this, and paper, show it all with a note. */
class Conditions {
  private rules = new Map<string, { name: string; words: string }>();
  private fields: FormField[];

  constructor(def: FormDef) {
    this.fields = def.sections.flatMap((s) => s.fields);
  }

  /** The class for something shown only then, and the note that says when. */
  use(only: OnlyWhen | undefined): { cls: string; note: string } {
    if (!only) return { cls: '', note: '' };
    const on = this.fields.find((f) => f.id === only.field)!;
    const picked = only.is.map((v) => `#${optionId(on, on.options!.indexOf(v))}:checked`).join(',');
    const rule = this.rules.get(picked) ?? { name: `if-${this.rules.size}`, words: only.is.join(', ') };
    this.rules.set(picked, rule);
    return { cls: ` ${rule.name}`, note: `<p class="when">Only for: ${e(rule.words)}</p>` };
  }

  style(): string {
    if (!this.rules.size) return '';
    const hide = [...this.rules].map(([picked, r]) => `form.fill:not(:has(${picked})) .${r.name}`).join(',');
    return `@supports selector(:has(*)){@media screen{${hide}{display:none}.when{display:none}}}`;
  }
}

/** Kept apart from `optionId`: a question named "color-1" isn't the second answer to "color". */
const controlId = (field: { id: string }) => `q-${field.id}`;

function fieldHtml(pack: Pack, f: FormField, typed: Typed, conditions: Conditions, always: boolean): string {
  const { cls, note } = conditions.use(f.only);
  const name = inputName(f);
  const id = controlId(f);
  const values = typed[name] || [];
  const value = e(values[0] || '');
  // The browser can't be told a hidden question is required, so the site checks those itself.
  const must = f.required && always && !f.only ? ' required' : '';
  const hintText = [f.required ? '' : 'Optional.', f.hint || ''].filter(Boolean).join(' ');
  const hint = hintText ? ` <span class="hint">${inline(hintText)}</span>` : '';
  const wrap = (inner: string) => `<div class="field${cls}">${note}${inner}</div>`;
  switch (f.type) {
    case 'choice':
    case 'choices': {
      const type = f.type === 'choice' ? 'radio' : 'checkbox';
      const picks = f.options!
        .map((o, i) => `<label class="radio"><input type="${type}" id="${optionId(f, i)}" name="${name}" value="${e(o)}"${values.includes(o) ? ' checked' : ''}${type === 'radio' ? must : ''}> ${e(o)}</label>`)
        .join('');
      const legend = f.type === 'choices' && !/pick|choose|all that/i.test(`${f.label} ${f.hint || ''}`) ? hint.replace(/<\/span>$/, ' Pick all that apply.</span>') || ' <span class="hint">Pick all that apply.</span>' : hint;
      return `<fieldset class="field${cls}"><legend>${inline(f.label)}${legend}</legend>${note}<div class="picks">${picks}</div></fieldset>`;
    }
    case 'urgency': {
      const picks = Object.entries(URGENCIES)
        .map(([key, words]) => `<label class="radio"><input type="radio" name="${name}" value="${key}"${values.includes(key) ? ' checked' : ''}${must}> ${e(words)}</label>`)
        .join('');
      return `<fieldset class="field${cls}"><legend>${inline(f.label)}${hint}</legend>${note}<div class="picks">${picks}</div></fieldset>`;
    }
    case 'spot':
      return spotField(pack, { name, value, cls, legend: `${inline(f.label)}${hint}`, note });
    case 'part': {
      const parts = pack.maintenance?.parts || [];
      const options = parts.map((p) => `<option value="${e(p.id)}"${values.includes(p.id) ? ' selected' : ''}>${e(p.label)}</option>`).join('');
      return wrap(`<label for="${id}">${inline(f.label)}${hint}</label><select id="${id}" name="${name}"${must}><option value="">${f.required ? 'Choose one' : 'Not sure, or not on this list'}</option>${options}</select><p class="onpaper">Circle one: ${e(parts.map((p) => p.label).join(' · '))}</p>`);
    }
    case 'agree':
      return wrap(`<label class="radio agree"><input type="checkbox" name="${name}" value="Yes"${values.length ? ' checked' : ''}${must}> <span>${inline(f.label)}${hint}</span></label>`);
    case 'paragraph':
      return wrap(`<label for="${id}">${inline(f.label)}${hint}</label><textarea id="${id}" name="${name}" maxlength="${f.max ?? FORM_MAX.paragraph}"${must}>${value}</textarea>`);
    case 'date':
      return wrap(`<label for="${id}">${inline(f.label)}${hint}</label><input id="${id}" name="${name}" type="date" value="${value}"${must}>`);
    case 'number':
      // A browser won't send a form while a number it can't show is out of range, so one that can be hidden is checked by the site.
      return wrap(`<label for="${id}">${inline(f.label)}${hint}</label><input class="number" id="${id}" name="${name}" inputmode="numeric" ${always && !f.only ? `type="number" min="0" max="${f.max ?? FORM_MAX.number}" step="1"` : 'type="text" maxlength="9"'} value="${value}"${must}>`);
    default:
      return wrap(`<label for="${id}">${inline(f.label)}${hint}</label><input id="${id}" name="${name}" type="text" maxlength="${f.max ?? FORM_MAX.text}" value="${value}"${must}>`);
  }
}

/** A form's own questions, and the CSS that shows the right ones. */
function questions(pack: Pack, def: FormDef, typed: Typed, uploads: boolean, filesOff: string): { html: string; style: string; unchecked: string } {
  const conditions = new Conditions(def);
  const html = def.sections
    .map((s, i) => {
      const { cls, note } = conditions.use(s.only);
      const fields = s.fields.map((f) => {
        if (f.type !== 'files') return fieldHtml(pack, f, typed, conditions, !s.only);
        return uploads || filesOff ? fileField(plainWords(f.label), f.hint || 'Optional.', filesOff) : `<p class="card"><strong>${e(plainWords(f.label))}.</strong> ${inline(f.hint || '')} <span class="noprint">The manager will tell you where to send these.</span></p>`;
      });
      return `<section class="form-part${cls}"${s.title ? ` aria-labelledby="part-${i}"` : ''}>${s.title ? `<h2 id="part-${i}">${e(s.title)}</h2>` : ''}${note}${s.text ? `<p>${inline(s.text)}</p>` : ''}${fields.join('')}</section>`;
    })
    .join('');
  // The same goes for a half-typed date in a hidden question. There the site checks the whole form.
  const hidesDate = def.sections.some((s) => s.fields.some((f) => f.type === 'date' && (s.only || f.only)));
  return { html, style: FORM_STYLE + (fieldOf(def, 'part') ? PART_STYLE : '') + (fieldOf(def, 'spot') ? SPOT_STYLE : '') + conditions.style(), unchecked: hidesDate ? ' novalidate' : '' };
}

const ABOUT_FIELDS: Record<About, { label: string; staffLabel: string; type: string; complete: string }> = {
  name: { label: 'Your name', staffLabel: 'Their name', type: 'text', complete: 'name' },
  place: { label: 'Your address in the neighborhood', staffLabel: 'Their address', type: 'text', complete: 'street-address' },
  email: { label: 'Email', staffLabel: 'Their email', type: 'email', complete: 'email' },
  phone: { label: 'Phone', staffLabel: 'Their phone', type: 'tel', complete: 'tel' },
};

function aboutFields(def: FormDef, typed: Typed, forStaff: boolean, emailHint = ''): string {
  return ABOUT_KEYS.filter((k) => def.about?.[k])
    .map((k) => {
      const f = ABOUT_FIELDS[k];
      const must = def.about![k] === 'required';
      const spot = k === 'place' && asksSpot(def);
      const hint = [must ? '' : 'Optional.', k === 'email' ? emailHint : '', spot ? "Where the problem is: your address, or the spot if it isn't at a home." : ''].filter(Boolean).join(' ');
      return `<div><label for="${k}">${spot ? 'Address or place' : forStaff ? f.staffLabel : f.label}${hint ? ` <span class="hint">${e(hint)}</span>` : ''}</label><input id="${k}" name="${k}" type="${f.type}" maxlength="${ABOUT_MAX[k]}" value="${e(typed[k]?.[0] || '')}"${forStaff ? '' : ` autocomplete="${f.complete}"`}${must ? ' required' : ''}></div>`;
    })
    .join('');
}

/** Printed at the top of a blank form, for people who would rather not type. */
function returnTo(pack: Pack): string {
  const m = pack.community.contacts.manager;
  return `<p class="onpaper">Return this form to ${e(m ? [m.name, m.org, m.email].filter(Boolean).join(', ') : 'the manager')}.</p>`;
}

const PAPER_NOTE = '<p class="noprint"><small>Rather use paper? Print this page, fill it in by hand and give it to the manager.</small></p>';

const closes = (form: LiveForm) => (form.closesOn ? `Open through ${showDate(form.closesOn)}.` : '');

export interface FillIn {
  typed: Typed;
  problems: string[];
  signedInAs?: string;
  /** Homes this person may answer for, on a form with one answer per home. */
  homes: HomeRow[];
  /** Answers a new one would replace, by this person or another in the same home. */
  earlier: AnswerRow[];
  personId?: string;
  /** Safe HTML: the check that the sender is a person. */
  check: string;
  uploads: boolean;
  /** Without uploads, shows the box for files switched off, with this note. */
  filesOff?: string;
  emailsSender: boolean;
  aiHelps?: boolean;
}

function earlierNote(pack: Pack, form: LiveForm, fill: FillIn): string {
  if (!fill.earlier.length) return '';
  const lines = fill.earlier.map((a) => {
    const mine = a.person_id && a.person_id === fill.personId;
    const who = mine ? 'You' : a.added_by ? 'The board or manager' : 'Someone in your home';
    return `${who} answered${perHome(form.def) && a.place ? ` for ${e(a.place)}` : ''} on ${e(stampText(pack, a.updated_at))}.`;
  });
  return `<p class="callout">${lines.join(' ')} Sending this form again replaces that answer.</p>`;
}

/** The page where someone fills in a form. */
export function fillPage(pack: Pack, form: LiveForm, fill: FillIn): string {
  const { def } = form;
  const isRequest = def.becomes === 'request';
  const { html, style, unchecked } = questions(pack, def, fill.typed, fill.uploads, fill.filesOff || '');
  const picked = fill.typed.home?.[0];
  const home = !perHome(def)
    ? ''
    : fill.homes.length === 1
      ? `<p class="card"><input type="hidden" name="home" value="${e(fill.homes[0].id)}">You're answering for <strong>${e(fill.homes[0].label)}</strong>. Each home has one answer, and you can change it until the form closes.</p>`
      : `<div><label for="home">Which home is this for? <span class="hint">Each home has one answer. You can change it until the form closes.</span></label><select id="home" name="home" required><option value="">Choose a home</option>${fill.homes.map((h) => `<option value="${e(h.id)}"${h.id === picked ? ' selected' : ''}>${e(h.label)}</option>`).join('')}</select></div>`;
  const about = aboutFields(def, fill.typed, false, isRequest && fill.emailsSender ? "We'll email you the private link and any updates." : '');
  const days = def.kind === 'architectural' ? pack.community.clocks?.architecturalDecisionDays : undefined;
  const after = isRequest
    ? `Your request goes to the board and the manager. You'll get a private link to follow it and add details.${days ? ` The board has ${days} days to decide once the application is complete.` : ''}${fill.aiHelps ? ` ${AI_HELPS}` : ''}`
    : 'Only the board and the manager see who sent each answer.';
  const upload = isRequest && fill.uploads && def.sections.some((s) => s.fields.some((f) => f.type === 'files'));
  const paper = isRequest || !perHome(def);
  const body = main(`${paper ? returnTo(pack) : ''}${form.details ? `<div class="card pre" style="max-width:720px">${e(form.details)}</div>` : ''}
${def.note ? `<div class="callout" style="max-width:720px"><p style="margin:0">${inline(def.note)}</p></div>` : ''}
${isRequest && fill.signedInAs ? `<p class="card noprint" style="max-width:720px">You're signed in as <strong>${e(fill.signedInAs)}</strong>. This request will also be on <a href="/me">your home page</a>.</p>` : ''}
${def.kind === 'maintenance' ? emergencyNote(pack) : ''}
${problemsBox(fill.problems)}
${earlierNote(pack, form, fill)}
<form class="stack fill" method="post" action="/forms/${e(form.key)}"${upload ? ' enctype="multipart/form-data"' : ''}${unchecked}>
${about || home ? `<section class="form-part about" aria-label="About you">${home}${about}</section>` : ''}
${html}
<div class="trap" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
${fill.check}
<p class="noprint" style="margin:0"><small>${e(after)}</small></p>
<div><button class="btn" type="submit">${e(def.button || (isRequest ? 'Send the request' : 'Send my answer'))}</button></div>
</form>
${paper ? PAPER_NOTE : ''}
${fieldOf(def, 'spot') ? spotScript(pack) : ''}`);
  const intro = [e(def.summary), closes(form) && `<strong>${e(closes(form))}</strong>`].filter(Boolean).join(' ');
  return layout(pack, form.title, '/forms', body, { title: form.title, intro, up: [['/forms', 'Forms']] }, style);
}

/** In place of the form when it can't be filled in: closed, or for people signed in with a home here. */
export function shutPage(pack: Pack, form: LiveForm, why: 'closed' | 'sign-in' | 'no-home' | 'sign-in-off'): string {
  const owners = whoFor(form.def) === 'owners';
  const whom = owners ? 'the owners of a home here' : 'owners and residents';
  const link = `/request?kind=question&title=${encodeURIComponent('Please link my sign-in to my home')}&body=${encodeURIComponent('My address: \nI am the owner / a resident (say which): ')}`;
  const text = {
    closed: `<p>This form is closed. If you still need to tell the board something, <a href="/request">send a request</a>.</p>`,
    'sign-in': `<p>This form is for ${whom}. Sign in with your email first, then open it from your home page.</p><p><a class="btn" href="/signin">Sign in</a></p>`,
    'no-home': `<p>This form is for ${whom}, and your sign-in isn't linked to ${owners ? 'a home you own' : 'a home'} yet. The manager links it after checking the owner list${owners ? '' : ' or the lease on file'}.</p><p><a class="btn" href="${e(link)}">Ask to link my home</a></p>`,
    'sign-in-off': `<p>This form is for ${whom}, and signing in isn't turned on for this site yet. Please ask the manager how to answer.</p>`,
  }[why];
  return layout(pack, form.title, '/forms', main(text), { title: form.title, up: [['/forms', 'Forms']] });
}

export function thanksPage(pack: Pack, form: LiveForm, signedIn: boolean): string {
  const again = !form.open ? '' : signedIn ? `<a href="/forms/${e(form.key)}">Change my answer</a>` : `<a href="/forms/${e(form.key)}">Fill it in again for someone else</a>`;
  const body = main(`<p role="status" class="callout" style="max-width:720px">${inline(form.def.thanks || 'Thank you. Your answer is in.')}</p>
<p>${[again, signedIn ? '<a href="/me">Your home page</a>' : '', '<a href="/forms">All forms</a>'].filter(Boolean).join(' · ')}</p>`);
  return layout(pack, form.title, '/forms', body, { title: form.title, up: [['/forms', 'Forms']] });
}

/** Every form this visitor can fill in now. `hidden` says some need a sign-in to see. */
export function formsPage(pack: Pack, forms: LiveForm[], hidden: boolean): string {
  const card = (f: LiveForm) =>
    `<li class="card"><h3><a href="/forms/${e(f.key)}">${e(f.title)}</a></h3><p>${e(f.def.summary)}</p>${f.closesOn ? `<p class="meta">${e(closes(f))}</p>` : ''}</li>`;
  const group = (id: string, title: string, list: LiveForm[]) => (list.length ? `<section aria-labelledby="${id}"><h2 id="${id}">${title}</h2><ul class="doclist">${list.map(card).join('')}</ul></section>` : '');
  const body = main(`${group('h-now', 'Open now', forms.filter((f) => f.started))}
${group('h-any', 'Any time', forms.filter((f) => !f.started))}
${forms.length ? '' : '<p>No forms are open right now.</p>'}
${hidden ? '<p class="card">Some forms are for owners and residents. <a href="/signin">Sign in</a> to see yours.</p>' : ''}
<p>For anything else, <a href="/request">send a request</a>.</p>`);
  return layout(pack, 'Forms', '/forms', body, { title: 'Forms', intro: 'Fill in a form here, or print it and fill it in by hand.' });
}

// ---------------------------------------------------------------------------
// The staff desk

const WHO_WORDS = { anyone: 'Anyone can answer', residents: 'Owners and residents, one answer per home', owners: 'Owners, one answer per home', staff: 'Staff only' } as const;

export interface DeskForm extends LiveForm {
  answers: number;
  last: string | null;
}

export function deskHead(staff: string, title: string, up: Array<[string, string]> = []): string {
  const trail = [['/desk', 'Staff desk'], ...up].map(([href, name]) => `<a href="${e(href)}">${e(name)}</a>`).join(' · ');
  return `<p class="label">${trail} · ${atDesk(staff)}</p><h1>${e(title)}</h1>`;
}

function openBadge(f: LiveForm): string {
  if (!f.open) return '<span class="badge owner">Closed</span>';
  return `<span class="badge">Open</span>${f.closesOn ? ` through ${e(showDate(f.closesOn))}` : ''}`;
}

/** /desk/forms: what's open, the records staff keep, and the templates to start from. */
export function deskForms(pack: Pack, staff: string, forms: DeskForm[], canAct: boolean, moreClosed = false): string {
  const templates = (pack.forms || []).filter((f) => f.template);
  const started = forms.filter((f) => f.started);
  const requests = forms.filter((f) => !f.started && f.def.becomes === 'request');
  const standing = forms.filter((f) => !f.started && f.def.becomes === 'answers');
  const [open, kept] = [standing.filter((f) => whoFor(f.def) !== 'staff'), standing.filter((f) => whoFor(f.def) === 'staff')];
  const table = (head: string[], rows: string[]) => `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const row = (f: DeskForm, middle: string) =>
    `<tr><th scope="row"><a href="/desk/forms/${e(f.key)}">${e(f.title)}</a><br><small>${e(WHO_WORDS[whoFor(f.def)])}</small></th><td>${middle}</td><td>${f.answers}</td><td>${f.last ? e(stampText(pack, f.last)) : '<small>None yet</small>'}</td></tr>`;
  const body = main(`${deskHead(staff, 'Forms')}
<section aria-labelledby="h-started" style="margin-top:24px"><h2 id="h-started">Started by staff</h2>
${started.length ? table(['Form', 'Status', 'Answers', 'Last answer'], started.map((f) => row(f, openBadge(f)))) : '<p>None yet. Start one from a template below.</p>'}${moreClosed ? '<p><a href="/desk/forms?closed=all">Show every closed form</a></p>' : ''}</section>
${templates.length ? `<section aria-labelledby="h-tpl"><h2 id="h-tpl">Templates</h2><ul class="doclist">${templates
    .map((t) => `<li class="card"><h3>${e(t.title)}</h3><p>${e(t.summary)}</p><p class="meta">${e(WHO_WORDS[whoFor(t)])}</p>${canAct ? `<p style="margin:0"><a class="btn outline" href="/desk/forms/new?from=${e(t.id)}">Start one<span class="sr">: ${e(t.title)}</span></a></p>` : ''}</li>`)
    .join('')}</ul></section>` : ''}
${open.length ? `<section aria-labelledby="h-open"><h2 id="h-open">Always open</h2>${table(['Form', 'What it is', 'Answers', 'Last answer'], open.map((f) => row(f, e(f.def.summary))))}</section>` : ''}
${kept.length ? `<section aria-labelledby="h-kept"><h2 id="h-kept">Records staff keep</h2>${table(['Record', 'What it is', 'Entries', 'Last one'], kept.map((f) => row(f, e(f.def.summary))))}</section>` : ''}
${requests.length ? `<section aria-labelledby="h-req"><h2 id="h-req">Request forms</h2><p>What comes in on these is on the <a href="/desk">requests list</a>, with a number and a history. To enter one that came on paper, fill in the form for the person.</p>${table(['Form', 'Kind of request', 'Sent', 'Last one'], requests
    .map((f) => `<tr><th scope="row"><a href="/forms/${e(f.key)}">${e(f.title)}</a></th><td>${e(KINDS[f.def.kind as Kind].label)}</td><td>${f.answers}</td><td>${f.last ? e(stampText(pack, f.last)) : '<small>None yet</small>'}</td></tr>`))}</section>` : ''}
<p><small>The forms and templates come from the community pack. To add one or change its questions, change forms.json there.</small></p>`);
  return layout(pack, 'Forms · Staff desk', '/desk', body, undefined, FORM_STYLE);
}

function setupFields(typed: Typed, closesHint: string): string {
  const v = (k: string) => e(typed[k]?.[0] || '');
  return `<div><label for="title">Title <span class="hint">What people see first, such as the event's name.</span></label><input id="title" name="title" type="text" maxlength="${FORM_MAX.title}" required value="${v('title')}"></div>
<div><label for="details">Details <span class="hint">Optional. When, where and anything people should know before they answer.</span></label><textarea id="details" name="details" maxlength="${FORM_MAX.details}">${v('details')}</textarea></div>
<div><label for="closes_on">Last day to answer <span class="hint">Optional. ${closesHint}</span></label><input id="closes_on" name="closes_on" type="date" value="${v('closes_on')}"></div>`;
}

/** Starting a form from a template. */
export function startPage(pack: Pack, staff: string, def: FormDef, typed: Typed, problems: string[]): string {
  const own = editable(def);
  const asked = def.sections.flatMap((s) => s.fields).filter((f) => !f.edit);
  const about = ABOUT_KEYS.filter((k) => def.about?.[k]).map((k) => ABOUT_FIELDS[k].label);
  const body = main(`${deskHead(staff, `Start: ${def.title}`, [['/desk/forms', 'Forms']])}
<p style="max-width:720px">${e(def.summary)} ${e(WHO_WORDS[whoFor(def)])}.</p>
${problemsBox(problems)}
<form class="stack" method="post" action="/desk/forms/new"><input type="hidden" name="from" value="${e(def.id)}">
${setupFields(typed, 'The form closes itself at the end of that day.')}
${own.map((f) => `<div><label for="label-${e(f.id)}">Question</label><input id="label-${e(f.id)}" name="label-${e(f.id)}" type="text" maxlength="${FORM_MAX.label}" required value="${e(typed[`label-${f.id}`]?.[0] ?? f.label)}"></div>
${f.options ? `<div><label for="options-${e(f.id)}">Answers to pick from <span class="hint">One on each line.</span></label><textarea id="options-${e(f.id)}" name="options-${e(f.id)}" required>${e(typed[`options-${f.id}`]?.[0] ?? f.options.join('\n'))}</textarea></div>` : ''}`).join('')}
${asked.length || about.length ? `<div class="card" style="margin:0"><p style="margin-top:0"><strong>The form ${own.length ? 'also ' : ''}asks:</strong></p><ul style="margin:0">${[...about.map(e), ...asked.map((f) => e(plainWords(f.label)))].map((q) => `<li>${q}</li>`).join('')}</ul></div>` : ''}
<div><button class="btn" type="submit">Start the form</button></div></form>`);
  return layout(pack, `Start: ${def.title} · Staff desk`, '/desk', body, undefined, FORM_STYLE);
}

function totalsHtml(list: Total[]): string {
  if (!list.length) return '';
  const cards = list
    .map((t) => {
      if (!t.counts) return `<li class="card"><p class="label">${inline(t.label)}</p><p style="margin:0"><strong style="font-size:28px">${t.sum}</strong> <small>from ${t.answered} ${t.answered === 1 ? 'answer' : 'answers'}</small></p></li>`;
      return `<li class="card"><p class="label">${inline(t.label)}</p><table><thead class="sr"><tr><th scope="col">Answer</th><th scope="col">How many</th></tr></thead><tbody>${t.counts.map((c) => `<tr><th scope="row" style="font-weight:400">${e(c.option)}</th><td style="text-align:right"><strong>${c.n}</strong></td></tr>`).join('')}</tbody></table></li>`;
    })
    .join('');
  return `<section aria-labelledby="h-totals"><h2 id="h-totals">Totals</h2><ul class="doclist">${cards}</ul></section>`;
}

function whoSent(form: LiveForm, a: AnswerRow): string {
  const contact = [a.email || a.person_email, a.phone].filter(Boolean).map((c) => e(c!)).join(' · ');
  const name = a.name || a.place || (whoFor(form.def) === 'staff' ? '' : 'No name given');
  return `${name ? `<strong>${e(name)}</strong>` : ''}${a.name && a.place ? ` · ${e(a.place)}` : ''}${contact ? `<br><small>${contact}</small>` : ''}`;
}

/** The most answers one page lists. Totals and the download always cover every answer. */
const SHOWN = 300;

export interface DeskFormView {
  link: string;
  rows: AnswerRow[];
  totals: Total[];
  typed: Typed;
  problems: string[];
  notice: string;
  canAct: boolean;
}

/** One form on the desk: its totals, every answer, and (when staff started it) its settings. */
export function deskForm(pack: Pack, staff: string, form: LiveForm, view: DeskFormView): string {
  const { rows, canAct } = view;
  const forStaff = whoFor(form.def) === 'staff';
  const here = `/desk/forms/${form.key}`;
  const act = (action: string, inner: string) => `<form method="post" action="${e(here)}" class="inline-form"><input type="hidden" name="action" value="${action}">${inner}</form>`;
  const remove = (a: AnswerRow) => (canAct ? `<details class="remove"><summary>Remove</summary>${act('remove', `<input type="hidden" name="answer" value="${a.id}"><button class="btn outline" type="submit">Yes, remove this ${forStaff ? 'record' : 'answer'}</button>`)}</details>` : '');
  const meta = (a: AnswerRow) => `${e(stampText(pack, a.updated_at))}${a.updated_at !== a.created_at ? ' (changed)' : ''}${a.added_by ? ` · added by ${e(a.added_by)}` : ''}`;
  const shown = rows.slice(-SHOWN);
  const list = !rows.length
    ? `<p>${forStaff ? 'Nothing here yet.' : 'No answers yet.'}</p>`
    : `${shown.length < rows.length ? `<p>These are the newest ${SHOWN}. ${forStaff ? 'The download has' : 'The totals and the download cover'} them all.</p>` : ''}<ol class="events">${(forStaff ? [...shown].reverse() : shown)
        .map((a) => `<li><p class="meta">${meta(a)}</p>${whoSent(form, a) ? `<p style="margin:0 0 8px">${whoSent(form, a)}</p>` : ''}${answerList(pack, parseAnswers(a.answers) || [])}${remove(a)}</li>`)
        .join('')}</ol>`;
  const { started } = form;
  const settings = started && canAct
    ? `<section class="card" aria-labelledby="h-set"><h2 id="h-set" style="font-size:21px">${form.open ? 'Open' : 'Closed'}</h2>
<p>${form.open ? (form.closesOn ? `Closes at the end of ${e(showDate(form.closesOn))}.` : 'Open until you close it.') : 'Nobody can answer it now.'}</p>
${form.open ? act('close', '<button class="btn outline" type="submit">Close it now</button>') : act('reopen', '<button class="btn outline" type="submit">Open it again</button>')}
<details${view.problems.length ? ' open' : ''}><summary>Change the title, details or last day</summary><form class="stack" method="post" action="${e(here)}"><input type="hidden" name="action" value="change">${setupFields(view.typed, 'Leave it empty to keep the form open until you close it.')}<div><button class="btn outline" type="submit">Save</button></div></form></details>
<p style="margin-bottom:0"><small>Started by ${e(started.by)}, ${e(stampText(pack, started.at))}.</small></p></section>`
    : '';
  const share = forStaff || !form.open
    ? ''
    : `<section class="card" aria-labelledby="h-share"><h2 id="h-share" style="font-size:21px">Share it</h2><p>${e(WHO_WORDS[whoFor(form.def)])}. This link is safe to email or post.</p><p class="linkbox"><a href="${e(view.link)}">${e(view.link)}</a></p></section>`;
  const add = canAct && (form.open || !perHome(form.def)) ? `<a class="btn${forStaff ? '' : ' outline'}" href="${e(here)}?view=add">${forStaff ? 'Add one' : 'Add an answer from paper or phone'}</a>` : '';
  const body = main(`${deskHead(staff, form.title, [['/desk/forms', 'Forms']])}
<p style="max-width:780px">${e(form.def.summary)}</p>
${view.notice ? `<p role="status" class="callout">${e(view.notice)}</p>` : ''}
${problemsBox(view.problems)}
<div class="cols" style="margin-top:16px"><div>
${rows.length ? totalsHtml(view.totals) : ''}
<section aria-labelledby="h-ans"><h2 id="h-ans">${forStaff ? 'Records' : `Answers (${rows.length})`}</h2>
<p class="inline-form">${add}${rows.length ? `<a class="btn outline" href="${e(here)}.csv">Download for a spreadsheet</a>` : ''}</p>
${list}</section>
</div><aside>${share}${settings}
<p><small>Answers can name people. Keep downloads as private as the desk.</small></p></aside></div>`);
  return layout(pack, `${form.title} · Staff desk`, '/desk', body, undefined, FORM_STYLE);
}

/** Staff type in an answer that came on paper or by phone, or a record only staff keep. */
export function addPage(pack: Pack, staff: string, form: LiveForm, typed: Typed, problems: string[], homes: string[]): string {
  const { def } = form;
  const forStaff = whoFor(def) === 'staff';
  const { html, style, unchecked } = questions(pack, def, typed, false);
  const home = perHome(def)
    ? `<div><label for="place">Which home is it for? <span class="hint">The address. Each home has one answer.</span></label><input id="place" name="place" type="text" list="homes" maxlength="${ABOUT_MAX.place}" required value="${e(typed.place?.[0] || '')}"><datalist id="homes">${homes.map((h) => `<option value="${e(h)}"></option>`).join('')}</datalist></div>`
    : '';
  const about = aboutFields(def, typed, true);
  const body = main(`${deskHead(staff, forStaff ? form.title : `Add an answer: ${form.title}`, [['/desk/forms', 'Forms'], [`/desk/forms/${form.key}`, form.title]])}
${def.note ? `<div class="callout" style="max-width:720px"><p style="margin:0">${inline(def.note)}</p></div>` : ''}
${forStaff ? '' : '<p style="max-width:720px">For an answer that came on paper, by phone or in person. Your name is kept with it.</p>'}
${problemsBox(problems)}
<form class="stack fill" method="post" action="/desk/forms/${e(form.key)}"${unchecked}><input type="hidden" name="action" value="add">
${home || about ? `<section class="form-part" aria-label="Who it's from">${home}${about}</section>` : ''}
${html}
<div><button class="btn" type="submit">${e(forStaff ? def.button || 'Save the record' : 'Add the answer')}</button></div></form>`);
  return layout(pack, `${form.title} · Staff desk`, '/desk', body, undefined, style);
}

/** Forms waiting for this person, on their home page. */
export function waitingForms(forms: LiveForm[]): string {
  if (!forms.length) return '';
  return `<section class="callout" aria-labelledby="h-forms"><h2 id="h-forms" style="font-size:21px">Waiting for your answer</h2><ul style="margin:0;padding-left:20px">${forms
    .map((f) => `<li><a href="/forms/${e(f.key)}">${e(f.title)}</a>${f.closesOn ? `, open through ${e(showDate(f.closesOn))}` : ''}</li>`)
    .join('')}</ul></section>`;
}
