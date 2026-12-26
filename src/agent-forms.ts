// Links an AI agent can hand its person to one of the board room's own forms, with the words already
// in it (docs/agents.md#filled-in-forms). Nothing here writes: the agent gets an address back, and
// the person opens it, reads it and presses the button, or doesn't.

import { dayIn, link, shown, type AgentContext, type AgentTool, type Args, type Out } from './agent-context.ts';
import { boxLimit, checkValues, columnLabel, editableColumns, getItem, listDecisions, listItems, readDate, type ItemKind } from './board.ts';
import { today } from './clocks.ts';
import { fillLink, nextWith } from './fill-in.ts';
import { ToolProblem } from './mcp.ts';
import { timeZoneOf } from './requests.ts';

const PROJECTS = '/desk/board/projects';
const CALENDAR = '/desk/board/calendar';
const DECISIONS = '/desk/board/decisions';

/** What the agent called a box, and the column it is. */
const PROJECT_BOXES = { title: 'title', lead: 'owner', status: 'status', due: 'due', next_step: 'next' } as const;
const DATE_BOXES = { title: 'title', time: 'time', place: 'place', lead: 'owner', note: 'note' } as const;

/** The arguments as the form's own boxes. A community picks its columns, so one it doesn't have is said rather than lost. */
async function boxes(c: AgentContext, kind: ItemKind, args: Args, names: Record<string, string>): Promise<Record<string, string>> {
  const columns = editableColumns(c.pack, kind);
  const out: Record<string, string> = {};
  for (const [arg, key] of Object.entries(names)) {
    const text = String(args[arg] ?? '').trim();
    if (!text) continue;
    const column = columns.find((x) => x.key === key);
    if (!column) throw new ToolProblem(`This community's form has no box for "${arg}". Leave it out, or put it in another box.`);
    if (text.length > boxLimit(column)) throw new ToolProblem(`"${arg}" is too long: this community's box for it holds ${boxLimit(column)} characters.`);
    // The form's menu has the community's own statuses and any a project already has. A person can still type another.
    const own = key === 'status' ? column.choices?.map((x) => (typeof x === 'string' ? x : x.value)) : undefined;
    const choices = own?.length ? [...new Set([...own, ...(await listItems(c.db, kind)).flatMap((i) => i.status || [])])] : undefined;
    const choice = choices?.find((x) => x.toLowerCase() === text.toLowerCase());
    if (choices && !choice) throw new ToolProblem(`"${arg}" must be one of: ${choices.map(shown).join(', ')}.`);
    out[key] = choice ?? text;
  }
  return out;
}

function handOver(c: AgentContext, form: string, path: string, values: Record<string, string>, button: string, more: Out = {}, at = ''): Out {
  const { page } = link(c, fillLink(path, values, at));
  if (!page) throw new ToolProblem("This site hasn't said what its own address is, so there is no link to give. Write the words out for the person instead.");
  return { form, saved: false, link: page, next: `Nothing is saved. Give the person this link. They read the form, change what they like and press "${button}".`, ...more };
}

const problemsIn = (problems: string[]) => {
  if (problems.length) throw new ToolProblem(problems.join(' '));
};

export const FORM_TOOLS: AgentTool[] = [
  {
    name: 'fill_in_project',
    title: 'Fill in a project form',
    description: 'Makes a link to the app\'s own project form with your words in it, for the person to read and save. Without an id it is a new project. With one it is a change to that project: next_step goes under what is there now, and the others take the place of what is there. It saves nothing, so never say the project was added or changed.',
    input: {
      id: { type: 'string', maxLength: 20, description: 'The ID of a project that is on the list. Leave it out for a new one.' },
      title: { type: 'string', maxLength: 200, description: 'What to call a new project.' },
      lead: { type: 'string', maxLength: 100, description: 'Who has it, as written in the project list.' },
      status: { type: 'string', maxLength: 100, description: 'A status the project list uses.' },
      due: { type: 'string', maxLength: 100, description: 'When it is due, such as "Mar 4, 2027".' },
      next_step: { type: 'string', maxLength: 1500, description: 'What has to happen next.' },
    },
    needs: ['forms'],
    async run(args, c) {
      const values = await boxes(c, 'project', args, PROJECT_BOXES);
      if (args.id === undefined) {
        problemsIn(checkValues('project', values, true));
        return handOver(c, 'Add a project', `${PROJECTS}/new`, values, 'Add the project');
      }
      const item = await getItem(c.db, 'project', String(args.id));
      if (!item || item.archived) throw new ToolProblem('There is no project on the list with that ID. list_projects has them all. Leave the ID out for a new one.');
      if (values.title) throw new ToolProblem('A link can\'t rename a project. Leave the title out.');
      if (!Object.keys(values).length) throw new ToolProblem('Say what to change: the lead, the status, the due date or the next step.');
      const now = item.fields.next || '';
      const box = editableColumns(c.pack, 'project').find((x) => x.key === 'next');
      if (box && values.next && nextWith(now, values.next, boxLimit(box)) === null) throw new ToolProblem(`"next_step" doesn't fit under what is there now: the box holds ${boxLimit(box)} characters and has ${now.length}. Make it shorter, or ask the person to shorten the box first.`);
      return handOver(c, `Change ${item.id}`, `${PROJECTS}/${encodeURIComponent(item.id)}`, values, 'Save changes', { project: { id: item.id, title: shown(item.title) }, boxes: Object.keys(values).map((k) => columnLabel(c.pack, 'project', k)) }, 'change');
    },
  },
  {
    name: 'fill_in_date',
    title: 'Fill in a calendar form',
    description: 'Makes a link to the app\'s own form for the board\'s calendar with a meeting or a deadline in it, for the person to read and save. Look at list_calendar first, in case it is there. It saves nothing, so never say the date was added.',
    input: {
      date: { type: 'string', maxLength: 10, description: 'The day, such as 2027-03-31.' },
      title: { type: 'string', maxLength: 200, description: 'What the date is for.' },
      meeting: { type: 'boolean', description: 'True for a board meeting.' },
      time: { type: 'string', maxLength: 40, description: 'Such as "6 PM" or "6 to 8 PM". Leave it out for all day.' },
      place: { type: 'string', maxLength: 200, description: 'Where it is.' },
      lead: { type: 'string', maxLength: 100, description: 'Who takes care of it.' },
      note: { type: 'string', maxLength: 1000, description: 'What has to happen, and where the date comes from.' },
    },
    required: ['date', 'title'],
    needs: ['forms'],
    async run(args, c) {
      const values: Record<string, string> = { date: dayIn(args, 'date')!, ...(await boxes(c, 'date', args, DATE_BOXES)) };
      if (args.meeting === true) {
        // The category is what makes a date a meeting.
        if (!editableColumns(c.pack, 'date').some((x) => x.key === 'category')) throw new ToolProblem("This community's calendar doesn't tell meetings apart. Leave \"meeting\" out.");
        values.category = c.pack.board?.calendar?.meetings?.[0] || 'Meeting';
      }
      problemsIn(checkValues('date', values, true));
      return handOver(c, 'Add a date', `${CALENDAR}/new`, values, 'Add the date');
    },
  },
  {
    name: 'fill_in_decision',
    title: 'Fill in a decision form',
    description: 'Makes a link to the app\'s own form for the decision list with a decision in it, for the person to read and record. Only for something the board has already decided, that the minutes or the person told you: never for a motion that hasn\'t been voted on. It saves nothing, so never say the decision was recorded.',
    input: {
      decided_on: { type: 'string', maxLength: 10, description: 'The day of the vote, such as 2027-02-01.' },
      text: { type: 'string', maxLength: 1500, description: 'What was decided, the way the minutes say it.' },
      result: { type: 'string', maxLength: 60, description: 'How it came out, such as "Passed".' },
      vote: { type: 'string', maxLength: 100, description: 'The count, such as "4 to 0", only when a record or the person says it.' },
      project: { type: 'string', maxLength: 20, description: 'The ID of the project it is about.' },
      recorded_in: { type: 'string', maxLength: 200, description: 'Where it is written, such as "February 1, 2027 meeting minutes".' },
    },
    required: ['decided_on', 'text', 'result'],
    needs: ['forms'],
    async run(args, c) {
      const on = dayIn(args, 'decided_on')!;
      if (!readDate(on)) throw new ToolProblem('"decided_on" isn\'t a real day.');
      if (on > today(timeZoneOf(c.pack), c.now)) throw new ToolProblem('That day hasn\'t come yet. This form is for what the board has already decided. For a motion, write the words out for the person instead.');
      const text = (key: string) => String(args[key] ?? '').trim();
      const project = text('project');
      if (project && !(await getItem(c.db, 'project', project))) throw new ToolProblem('There is no project with that ID. list_projects has them all. Leave it out if the decision isn\'t about one.');
      const that = await listDecisions(c.db, { on });
      return handOver(c, 'Record a decision', DECISIONS, { decided_on: on, text: text('text'), result: text('result'), vote: text('vote'), project_id: project, source: text('recorded_in') }, 'Record the decision',
        that.length ? { already_recorded_that_day: that.map((d) => shown(d.text)) } : {}, 'record');
    },
  },
];
