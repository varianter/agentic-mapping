import { listItems } from './fields';

// The survey's questions, defined once: steps, forms, schemas, results and the CSV are built from these tables.
// A wave is pinned to the version it opened with, so results stay comparable; change wording in a new version.
// Options are anchored sentences, not bare numbers, so answers mean the same thing to everyone, in every wave.

export type Option = { value: string; label: string; hint?: string };
export type Row = { key: string; label: string; roles?: string[] };
// A model tier, by name and never by version, with a size class that compares across vendors.
export type Size = 'largest' | 'large' | 'mid' | 'small';
export type Tier = { key: string; label: string; size?: Size };
export type TierGroup = { option: string; label: string; tiers: Tier[] };
type Base = { name: string; prompt: string; hint?: string; required?: boolean };
export type Question =
  // `scale`: the options are ordered, low to high (any "Don’t know" sits off the scale), so an answer reads as a step on it.
  | Base & { kind: 'single'; options: Option[]; display?: 'cards' | 'chips' | 'select'; other?: boolean; scale?: boolean }
  // `other: 'list'` asks for the others one per line (a chip list with <tool-list>), not as one short text.
  | Base & { kind: 'multi'; options: Option[]; display?: 'cards' | 'chips'; other?: boolean | 'list' }
  | Base & { kind: 'matrix'; rows: Row[]; options: Option[]; legend?: boolean }
  // A percentage split per family ticked in the `from` question, each adding up to 100 over its tiers.
  | Base & { kind: 'shares'; from: string; groups: TierGroup[] }
  | Base & { kind: 'text' };
export type Step = { key: string; title: string; intro: string; questions: Question[] };
// `upgrades`: an earlier version this one only adds questions to, so a wave on it can move here without losing answers.
export type Survey = { version: number; minutes: number; steps: Step[]; upgrades?: { from: number; adds: string } };

export type SurveyAnswers = Record<string, string | string[]>;
// Who the context questions are about: the customer you mainly work for, or your own organization.
export type Subject = 'customer' | 'own';

const option = (value: string, label: string, hint?: string): Option => ({ value, label, ...(hint ? { hint } : {}) });

export const ROLES = [
  option('developer', 'Developer'),
  option('ux', 'UX'),
  option('ui', 'UI'),
  option('service-design', 'Service design'),
  option('product', 'Product manager'),
  option('project', 'Project / process'),
  option('data', 'Data / analytics'),
  option('other', 'Other'),
];

// Where you belong in Variant, for comparing offices; "Group" is for those in the Variant Group, not a local office.
export const OFFICES = [
  option('oslo', 'Oslo'),
  option('bergen', 'Bergen'),
  option('trondheim', 'Trondheim'),
  option('stavanger', 'Stavanger'),
  option('stockholm', 'Stockholm'),
  option('goteborg', 'Göteborg'),
  option('linkoping', 'Linköping'),
  option('group', 'Group', 'The Variant Group, not a local office.'),
];

// The headline maturity measure: how much of the work people hand to AI, one rung at a time.
export const AUTONOMY = [
  option('none', 'I don’t use AI for work', 'Everything is done by hand.'),
  option('chat', 'I ask questions in a chat', 'Explanations, drafts and ideas I copy from.'),
  option('suggest', 'It suggests while I work', 'Autocomplete and inline suggestions in my tools.'),
  option('stepwise', 'An agent makes changes, I approve each step', 'It edits files or designs; I review every change as it goes.'),
  option('handoff', 'I hand off a whole task and review the result', 'A ticket or a brief in, a finished change out.'),
  option('parallel', 'I run several agents at once', 'In parallel or in the background, while I steer and review.'),
  option('workflow', 'Agents are part of how we work', 'They run in our pipelines, board or reviews, and I supervise.'),
];

const TOOLS = [
  option('claude-code', 'Claude Code'),
  option('codex', 'Codex'),
  option('cursor', 'Cursor'),
  option('github-copilot', 'GitHub Copilot'),
  option('windsurf', 'Windsurf'),
  option('chat-apps', 'ChatGPT, Claude or Gemini apps'),
  option('m365-copilot', 'Microsoft 365 Copilot'),
  option('figma-ai', 'Figma AI'),
  option('builders', 'v0, Lovable or Bolt'),
  option('custom', 'Internal or custom agents'),
  option('other', 'Other'),
];

export const SIZES: { value: Size; label: string }[] = [
  { value: 'largest', label: 'Largest' },
  { value: 'large', label: 'Large' },
  { value: 'mid', label: 'Mid-size' },
  { value: 'small', label: 'Small and fast' },
];

const tier = (key: string, label: string, size?: Size): Tier => ({ key, label, ...(size ? { size } : {}) });

const AGREE = [
  option('1', 'Strongly disagree'),
  option('2', 'Disagree'),
  option('3', 'Neither'),
  option('4', 'Agree'),
  option('5', 'Strongly agree'),
];

const ALL_BUT_DEV = ['ux', 'ui', 'service-design', 'product', 'project', 'data'];

export const SURVEY_V1: Survey = {
  version: 1,
  minutes: 7,
  steps: [
    {
      key: 'you',
      title: 'About you',
      intro: 'No names. These answers let us compare roles, not people.',
      questions: [
        { kind: 'single', name: 'role', prompt: 'What is your main role?', options: ROLES, display: 'chips', required: true },
        {
          kind: 'single', name: 'experience', scale: true, prompt: 'How long have you worked in product development?', display: 'chips',
          options: [option('lt3', 'Under 3 years'), option('3-7', '3–7 years'), option('8-15', '8–15 years'), option('gt15', 'Over 15 years')],
        },
        {
          kind: 'single', name: 'context', prompt: 'Who have you mainly worked for these last three months?', required: true,
          hint: 'Later questions ask about them.',
          options: [
            option('customer', 'An external customer', 'On a customer project.'),
            option('own', 'My own organization', 'In-house work.'),
            option('between', 'Between projects', 'Answer about your most recent customer.'),
          ],
        },
      ],
    },
    {
      key: 'often',
      title: 'How often',
      intro: 'Think of the last two weeks, not your best or worst day.',
      questions: [
        {
          kind: 'single', name: 'frequency', scale: true, prompt: 'In the last two weeks, how often did you use AI at work?',
          options: [
            option('none', 'Not at all'),
            option('rarely', 'Once or twice'),
            option('weekly', 'Every week'),
            option('most-days', 'Most days'),
            option('daily', 'Every day, for much of the day'),
          ],
        },
        {
          kind: 'matrix', name: 'task', prompt: 'For the work you do, how do you use AI today?', hint: 'Skip what isn’t part of your work.',
          options: [option('never', 'Never'), option('tried', 'Tried it'), option('regular', 'Regularly'), option('default', 'It’s how I do it')],
          rows: [
            { key: 'code', label: 'Writing code', roles: ['developer', 'data'] },
            { key: 'review', label: 'Reviewing code', roles: ['developer'] },
            { key: 'test', label: 'Testing and QA', roles: ['developer', 'project'] },
            { key: 'ops', label: 'Debugging and operations', roles: ['developer'] },
            { key: 'research', label: 'Research and discovery', roles: ALL_BUT_DEV },
            { key: 'specs', label: 'Specs, stories and tickets', roles: ['developer', 'ux', 'service-design', 'product', 'project'] },
            { key: 'prototype', label: 'Prototyping and sketching ideas', roles: ['developer', 'ux', 'ui', 'service-design', 'product'] },
            { key: 'visual', label: 'Visual and UI design', roles: ['ux', 'ui'] },
            { key: 'analysis', label: 'Analysis and data', roles: ['data', 'product', 'ux', 'service-design', 'project'] },
            { key: 'planning', label: 'Planning and estimation', roles: ['developer', 'product', 'project'] },
            { key: 'writing', label: 'Writing and communication' },
            { key: 'meetings', label: 'Meeting notes and summaries' },
          ],
        },
      ],
    },
    {
      key: 'tools',
      title: 'Models and tools',
      intro: 'What you actually used in the last month.',
      questions: [
        {
          kind: 'multi', name: 'models', prompt: 'Which models did you use?', hint: 'By family; versions change too often to compare.', other: true,
          options: [
            option('claude', 'Anthropic Claude'),
            option('gpt', 'OpenAI GPT'),
            option('gemini', 'Google Gemini'),
            option('copilot', 'Microsoft Copilot', 'Whatever model it runs.'),
            option('mistral', 'Mistral'),
            option('open', 'Open-weight models', 'Llama, Qwen, DeepSeek…'),
            option('unknown', 'I don’t know which model'),
            option('other', 'Other'),
          ],
        },
        {
          kind: 'shares', name: 'share', from: 'models', prompt: 'For each provider, roughly how is your use split between its models?',
          hint: 'A percentage per provider, each adding up to 100. Tiers, not versions.',
          groups: [
            { option: 'claude', label: 'Anthropic Claude', tiers: [tier('fable', 'Fable', 'largest'), tier('opus', 'Opus', 'large'), tier('sonnet', 'Sonnet', 'mid'), tier('haiku', 'Haiku', 'small'), tier('claude-unknown', 'Not sure which')] },
            { option: 'gpt', label: 'OpenAI GPT', tiers: [tier('gpt-astra', 'GPT Astra', 'largest'), tier('gpt-sol', 'GPT Sol', 'large'), tier('gpt-terra', 'GPT Terra', 'mid'), tier('gpt-luna', 'GPT Luna', 'small'), tier('gpt-unknown', 'Not sure which')] },
            { option: 'gemini', label: 'Google Gemini', tiers: [tier('gemini-carbon', 'Gemini Carbon', 'large'), tier('gemini-argon', 'Gemini Argon', 'mid'), tier('gemini-hydrogen', 'Gemini Hydrogen', 'small'), tier('gemini-unknown', 'Not sure which')] },
            { option: 'mistral', label: 'Mistral', tiers: [tier('mistral-large', 'Mistral Large', 'large'), tier('mistral-medium', 'Mistral Medium', 'mid'), tier('mistral-small', 'Mistral Small', 'small'), tier('mistral-unknown', 'Not sure which')] },
          ],
        },
        {
          kind: 'single', name: 'model_choice', prompt: 'Who picks the model you use?',
          options: [
            option('me', 'I pick it myself, per task'),
            option('default', 'I use whatever my tool defaults to'),
            option('fixed', 'It’s chosen for me', 'By the customer or my employer.'),
            option('unknown', 'Don’t know'),
          ],
        },
        { kind: 'multi', name: 'tools', prompt: 'Which tools did you use?', options: TOOLS, other: 'list' },
        { kind: 'single', name: 'main_tool', prompt: 'Which one is your main tool?', options: TOOLS, display: 'select' },
        { kind: 'single', name: 'autonomy', scale: true, prompt: 'Which best describes how you usually work with AI?', hint: 'Pick your usual day, not what you’ve tried once.', options: AUTONOMY },
        {
          kind: 'multi', name: 'pays', prompt: 'Who pays for your AI tools?', hint: 'Tick all that apply: it can differ from tool to tool.', display: 'chips',
          options: [option('customer', 'The customer'), option('employer', 'My employer'), option('me', 'I do'), option('free', 'Free tiers')],
        },
      ],
    },
    {
      key: 'experience',
      title: 'How it’s going',
      intro: 'Your own experience, good and bad.',
      questions: [
        {
          kind: 'matrix', name: 'agree', prompt: 'How much do you agree?', options: AGREE,
          rows: [
            { key: 'enjoy', label: 'I enjoy working with AI.' },
            { key: 'quality', label: 'The quality of my work has improved.' },
            { key: 'faster', label: 'I deliver more in the same time.' },
            { key: 'value', label: 'The people I work for get more value from me.' },
            { key: 'trust', label: 'I use the output without checking it thoroughly.' },
            { key: 'skills', label: 'I worry about losing skills.' },
          ],
        },
        {
          kind: 'single', name: 'time_saved', scale: true, prompt: 'How much time does AI save you in a normal week?', display: 'chips',
          options: [option('none', 'None'), option('lt1', 'Under an hour'), option('1-3', '1–3 hours'), option('3-8', '3–8 hours'), option('gt8', 'More than 8 hours')],
        },
        {
          kind: 'single', name: 'blocker', prompt: 'What holds you back the most?',
          options: [
            option('rules', 'Rules where I work'),
            option('access', 'No access to the tools I need'),
            option('quality', 'The output isn’t good enough'),
            option('knowhow', 'I don’t know how to get more out of it'),
            option('time', 'No time to learn'),
            option('none', 'Nothing holds me back'),
          ],
        },
      ],
    },
    {
      key: 'context',
      title: '{Subject}',
      intro: 'Your view from where you sit. “Don’t know” is a useful answer.',
      questions: [
        {
          kind: 'single', name: 'expectation', scale: true, prompt: 'How does {subject} expect you to use AI?',
          options: [
            option('forbids', 'Forbids it', 'Not allowed in our work.'),
            option('tolerates', 'Tolerates it quietly', 'Allowed if nobody has to talk about it.'),
            option('neutral', 'Neutral', 'No stance either way.'),
            option('encourages', 'Encourages it', 'Welcome, and sometimes asked about.'),
            option('expects', 'Expects it', 'Assumed to be part of how we work.'),
            option('requires', 'Requires it and follows up', 'Measured or reported on.'),
            option('unknown', 'Don’t know'),
          ],
        },
        {
          kind: 'matrix', name: 'maturity', prompt: 'How far has {subject} come?', legend: true,
          options: [
            option('none', 'Not there', 'Nothing in place.'),
            option('emerging', 'Emerging', 'First steps, patchy.'),
            option('established', 'Established', 'In place and used.'),
            option('leading', 'Leading', 'Ahead of most, and improving it.'),
            option('unknown', 'Don’t know'),
          ],
          rows: [
            { key: 'policy', label: 'Guidelines and policy for AI' },
            { key: 'tooling', label: 'Approved AI tools' },
            { key: 'data', label: 'Clearance to use AI with code and data' },
            { key: 'leadership', label: 'Leadership’s stance' },
            { key: 'teams', label: 'Use of AI in their own teams' },
            { key: 'product', label: 'AI in the products they build' },
          ],
        },
        {
          kind: 'single', name: 'industry', prompt: 'Which industry is {subject} in?', hint: 'No names: the industry is enough.', display: 'select', other: true,
          options: [
            option('public', 'Public sector'),
            option('finance', 'Finance / insurance'),
            option('energy', 'Energy'),
            option('health', 'Health'),
            option('retail', 'Retail / e-commerce'),
            option('media', 'Media'),
            option('transport', 'Transport / logistics'),
            option('telecom', 'Telecom'),
            option('manufacturing', 'Manufacturing / industry'),
            option('tech', 'Tech / SaaS'),
            option('non-profit', 'Non-profit'),
            option('other', 'Other'),
          ],
        },
        {
          kind: 'single', name: 'size', scale: true, prompt: 'How many people work on product development at {subject}?', hint: 'Developers, designers, product and data, not everyone employed.', display: 'chips',
          options: [option('lt10', 'Under 10'), option('10-50', '10–50'), option('50-200', '50–200'), option('200-1000', '200–1000'), option('gt1000', 'Over 1000'), option('unknown', 'Don’t know')],
        },
      ],
    },
    {
      key: 'last',
      title: 'Last word',
      intro: 'Optional, and the most useful answers for us to read.',
      questions: [
        { kind: 'text', name: 'wish', prompt: 'One thing that would help you get more out of AI' },
        {
          kind: 'text', name: 'workplace', prompt: 'What should your workplace set up or enable so you can do more with AI? What do you miss today?',
          hint: 'Tools and licences, access, guidelines, established best practices, time to learn, training, people to learn from…',
        },
      ],
    },
  ],
};

// v2: asks for your Variant office first, so offices can be compared.
export const SURVEY_V2: Survey = {
  ...SURVEY_V1,
  version: 2,
  upgrades: { from: 1, adds: 'your office' },
  steps: SURVEY_V1.steps.map((step) => (step.key === 'you'
    ? {
      ...step,
      intro: 'No names. These answers let us compare offices and roles, not people.',
      questions: [{ kind: 'single', name: 'office', prompt: 'Which Variant office do you belong to?', options: OFFICES, display: 'chips', required: true }, ...step.questions],
    }
    : step)),
};

export const SURVEYS: Record<number, Survey> = { 1: SURVEY_V1, 2: SURVEY_V2 };
export const LATEST_SURVEY = SURVEY_V2;
export const surveyFor = (version: number) => SURVEYS[version] ?? LATEST_SURVEY;
// The version a wave on `version` can move to, if any.
export const upgradeFor = (version: number) => Object.values(SURVEYS).find((survey) => survey.upgrades?.from === version);

// A matrix row is its own answer, `<question>_<row>`; "Other" options add a short text answer, `<question>_other`.
export const rowField = (question: Question, row: Row) => `${question.name}_${row.key}`;
export const otherField = (question: Question) => `${question.name}_other`;

export const subjectOf = (answers: SurveyAnswers): Subject => (answers.context === 'own' ? 'own' : 'customer');
const SUBJECT_TEXT = { customer: 'your customer', own: 'your organization' };
// Context questions read "your customer" or "your organization", from step 1's answer.
export const phrase = (text: string, subject: Subject) => text
  .replaceAll('{subject}', SUBJECT_TEXT[subject])
  .replaceAll('{Subject}', SUBJECT_TEXT[subject].replace(/^./, (first) => first.toUpperCase()));

// Rows meant for some roles only; without a role, or with "Other", every row shows.
export const rowsFor = (question: Extract<Question, { kind: 'matrix' }>, answers: SurveyAnswers) => {
  const role = typeof answers.role === 'string' ? answers.role : '';
  return question.rows.filter((row) => !row.roles || !role || role === 'other' || row.roles.includes(role));
};

export const tierField = (question: Question, item: Tier) => `${question.name}_${item.key}`;

// Every answer name a question can hold, in order.
export const questionFields = (question: Question) => (question.kind === 'matrix'
  ? question.rows.map((row) => rowField(question, row))
  : question.kind === 'shares'
    ? question.groups.flatMap((group) => group.tiers.map((item) => tierField(question, item)))
    : [question.name, ...('other' in question && question.other ? [otherField(question)] : [])]);
export const surveyFields = (survey: Survey) => survey.steps.flatMap((step) => step.questions.flatMap(questionFields));

// How far a response has come: the share of the survey's questions with any answer, from 0 to 1.
export function answeredShare(survey: Survey, answers: SurveyAnswers) {
  const questions = survey.steps.flatMap((step) => step.questions);
  const given = (value: unknown) => (Array.isArray(value) ? value.some((item) => String(item).trim()) : typeof value === 'string' && Boolean(value.trim()));
  const answered = questions.filter((question) => questionFields(question).some((name) => given(answers[name]))).length;
  return questions.length ? answered / questions.length : 0;
}

export const labelOf = (question: Question, value: string) => (question.kind === 'text' || question.kind === 'shares' ? value : question.options.find((item) => item.value === value)?.label ?? value);

// What a step's form posted, merged into the stored answers. Checkboxes send nothing when none are ticked, so a
// multi-choice question in the step is cleared then; other questions keep their answer until a new one comes.
export function applyStep(answers: SurveyAnswers, step: Step, posted: SurveyAnswers): SurveyAnswers {
  const result = { ...answers };
  for (const question of step.questions) {
    if (question.kind === 'multi') result[question.name] = [posted[question.name] ?? []].flat();
    for (const name of questionFields(question)) {
      if (question.kind === 'multi' && name === question.name) continue;
      if (posted[name] !== undefined) result[name] = posted[name];
    }
  }
  // A list of others stands for Other: it's ticked exactly while the list has items.
  for (const question of step.questions) {
    if (question.kind !== 'multi' || question.other !== 'list') continue;
    const picked = [result[question.name] ?? []].flat().filter((value) => value !== 'other');
    result[question.name] = listItems(String(result[otherField(question)] ?? '')).length ? [...picked, 'other'] : picked;
  }
  // A split only covers the families still ticked.
  for (const question of step.questions) {
    if (question.kind !== 'shares') continue;
    const ticked = new Set([result[question.from] ?? []].flat());
    for (const group of question.groups) if (!ticked.has(group.option)) for (const item of group.tiers) delete result[tierField(question, item)];
  }
  return result;
}

// The context step's answers are about step 1's subject. When that changes, they were about someone else: clear
// them rather than let them count for the new subject.
export function keepSubject(survey: Survey, before: SurveyAnswers, after: SurveyAnswers): SurveyAnswers {
  if (subjectOf(before) === subjectOf(after)) return after;
  const about = new Set(survey.steps.filter((step) => step.key === 'context').flatMap((step) => step.questions.flatMap(questionFields)));
  return Object.fromEntries(Object.entries(after).filter(([name]) => !about.has(name)));
}

// The families ticked in a split's `from` question, and one family's total over its tiers.
export const tickedGroups = (question: Extract<Question, { kind: 'shares' }>, answers: SurveyAnswers) => {
  const ticked = [answers[question.from] ?? []].flat();
  return question.groups.filter((group) => ticked.includes(group.option));
};
export const groupTotal = (question: Extract<Question, { kind: 'shares' }>, group: TierGroup, answers: SurveyAnswers) => group.tiers
  .reduce((sum, item) => sum + (Number(answers[tierField(question, item)]) || 0), 0);

// Questions a step needs answered before moving on; everything else can be skipped.
export const missingRequired = (step: Step, answers: SurveyAnswers) => step.questions
  .filter((question) => question.required && !(typeof answers[question.name] === 'string' && answers[question.name]))
  .map((question) => question.name);

// A family's split that was started but doesn't add up to 100. An empty split is a skipped question.
export const unevenShares = (step: Step, answers: SurveyAnswers) => step.questions.flatMap((question) => (question.kind === 'shares'
  ? tickedGroups(question, answers).map((group) => ({ name: question.name, group: group.label, total: groupTotal(question, group, answers) })).filter(({ total }) => total !== 0 && total !== 100)
  : []));

// A respondent's own answers, step by step, shaped to be drawn: a step on a scale, picked chips, matrix rows on
// their scale, splits as percentages, or free text. Labels, not values. Unanswered questions are left out, and a
// step with none still shows, so it can be filled in.
type Placed = { label: string; at: number; of: number };
export type ReadAnswer = { prompt: string } & (
  | { kind: 'text'; text: string }
  | { kind: 'chips'; items: string[] }
  // `at` counts from 1; 0 is off the scale, such as "Don’t know".
  | { kind: 'scale' } & Placed
  | { kind: 'rows'; rows: (Placed & { row: string })[] }
  | { kind: 'split'; groups: { label: string; tiers: { label: string; percent: number }[] }[] });
export type ReadStep = { title: string; answers: ReadAnswer[] };

const place = (options: Option[], value: string): Placed => {
  const steps = options.filter((item) => item.value !== 'unknown');
  return { label: options.find((item) => item.value === value)?.label ?? value, at: steps.findIndex((item) => item.value === value) + 1, of: steps.length };
};

export function readAnswers(survey: Survey, answers: SurveyAnswers): ReadStep[] {
  const subject = subjectOf(answers);
  const one = (name: string) => (typeof answers[name] === 'string' ? (answers[name] as string).trim() : '');
  const read = (question: Question): ReadAnswer | undefined => {
    const prompt = phrase(question.prompt, subject);
    if (question.kind === 'text') return one(question.name) ? { prompt, kind: 'text', text: one(question.name) } : undefined;
    if (question.kind === 'matrix') {
      const rows = rowsFor(question, answers).filter((row) => one(rowField(question, row)))
        .map((row) => ({ row: phrase(row.label, subject), ...place(question.options, one(rowField(question, row))) }));
      return rows.length ? { prompt, kind: 'rows', rows } : undefined;
    }
    if (question.kind === 'shares') {
      const groups = tickedGroups(question, answers).filter((group) => groupTotal(question, group, answers) > 0)
        .map((group) => ({ label: group.label, tiers: group.tiers.map((item) => ({ label: item.label, percent: Number(one(tierField(question, item))) || 0 })).filter((item) => item.percent > 0) }));
      return groups.length ? { prompt, kind: 'split', groups } : undefined;
    }
    if (question.kind === 'single' && question.scale && one(question.name)) return { prompt, kind: 'scale', ...place(question.options, one(question.name)) };
    const other = question.other === 'list' ? listItems(one(otherField(question))) : [one(otherField(question))].filter(Boolean);
    const items = [answers[question.name] ?? []].flat().filter(Boolean)
      .flatMap((value) => (value === 'other' && other.length ? other : [labelOf(question, value)]));
    return items.length ? { prompt, kind: 'chips', items } : undefined;
  };
  return survey.steps.map((step) => ({
    title: phrase(step.title, subject),
    answers: step.questions.map(read).filter((answer) => answer !== undefined),
  }));
}
