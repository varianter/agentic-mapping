import { expect, test } from 'bun:test';
import { unzipSync } from 'fflate';
import { SURVEY_V1, SURVEY_V2 } from '../server/domain/survey';
import { summarize } from '../server/domain/surveyResults';
import type { SurveyResponse } from '../server/domain/waves';
import { groupWithWave, setup } from './helpers';

let id = 0;
const response = (answers: SurveyResponse['answers'], submitted = true): SurveyResponse => ({
  id: String(++id), waveId: 'w', version: 1, answers, createdAt: id, updatedAt: id, revision: 1, ...(submitted ? { submittedAt: id } : {}),
});
const many = (count: number, answers: SurveyResponse['answers']) => Array.from({ length: count }, () => response(answers));
const question = (summary: ReturnType<typeof summarize>, title: string, name: string) => summary.sections.find((section) => section.title === title)!.questions.find((result) => result.question.name === name)!;

test('results count submitted answers per option, split context answers by subject and show small groups', () => {
  const responses = [
    ...many(4, { role: 'developer', context: 'customer', autonomy: 'handoff', models: ['claude', 'gpt'], expectation: 'expects' }),
    ...many(2, { role: 'ux', context: 'own', autonomy: 'chat', models: ['gpt'], expectation: 'neutral' }),
    response({ role: 'ux', autonomy: 'workflow' }, false),
  ];
  const summary = summarize(SURVEY_V1, responses);
  expect(summary).toMatchObject({ n: 6 });
  const autonomy = question(summary, 'Models and tools', 'autonomy');
  expect(autonomy.kind === 'choice' && autonomy.tallies.filter((item) => item.count).map((item) => [item.value, item.count])).toEqual([['chat', 2], ['handoff', 4]]);
  const models = question(summary, 'Models and tools', 'models');
  expect(models.kind === 'choice' && models.tallies.find((item) => item.value === 'gpt')!.count).toBe(6);
  const customers = summary.sections.find((section) => section.title === 'About customers')!;
  const own = summary.sections.find((section) => section.title === 'About their own organization')!;
  expect([customers.n, own.n]).toEqual([4, 2]);
  // A row only some roles answer shows its own count, however few did.
  const tasks = question(summarize(SURVEY_V1, [...many(1, { role: 'developer', task_code: 'default' }), ...many(4, { role: 'ui', task_visual: 'regular' })]), 'How often', 'task');
  expect(tasks.kind === 'matrix' && tasks.rows.find((row) => row.label === 'Writing code')).toMatchObject({ answered: 1 });
  expect(tasks.kind === 'matrix' && tasks.rows.find((row) => row.label === 'Writing code')!.tallies.find((item) => item.value === 'default')!.count).toBe(1);
  // A role filter with few answers still shows them.
  expect(summarize(SURVEY_V1, responses, { roles: ['ux'] })).toMatchObject({ n: 2 });
  // Several roles add up.
  expect(summarize(SURVEY_V1, responses, { roles: ['ux', 'developer'] })).toMatchObject({ n: 6 });
});

test('results filter by offices, together with roles', () => {
  const responses = [
    ...many(3, { office: 'oslo', role: 'developer' }),
    ...many(2, { office: 'bergen', role: 'developer' }),
    ...many(1, { office: 'oslo', role: 'ux' }),
    ...many(1, { office: 'group', role: 'ux' }),
  ];
  expect(summarize(SURVEY_V2, responses, { offices: ['oslo'] })).toMatchObject({ n: 4 });
  expect(summarize(SURVEY_V2, responses, { offices: ['oslo', 'group'] })).toMatchObject({ n: 5 });
  expect(summarize(SURVEY_V2, responses, { offices: ['oslo'], roles: ['developer'] })).toMatchObject({ n: 3 });
  const office = question(summarize(SURVEY_V2, responses), 'About you', 'office');
  expect(office.kind === 'choice' && office.tallies.map((item) => item.count)).toEqual([4, 2, 0, 0, 0, 0, 0, 1]);
  // Those who answered before the office question are counted apart; v1 never asked.
  expect(summarize(SURVEY_V2, [...responses, ...many(2, { role: 'ux' })])).toMatchObject({ n: 9, noOffice: 2 });
  expect(summarize(SURVEY_V1, many(2, { role: 'ux' }))).toMatchObject({ noOffice: 0 });
});

test('interviewers read a wave’s results; drafts are counted apart and never shown', async () => {
  const { owner, browser, send, store } = setup();
  await groupWithWave(owner);
  const [key] = await store.keys('wave:company-a:');
  const waveId = key.split(':').pop()!;
  for (const answers of many(5, { role: 'developer', context: 'customer', autonomy: 'parallel', wish: 'Synthetic wish' })) {
    await store.set(`response:${waveId}:${answers.id}`, { ...answers, waveId });
  }
  await browser()('/company-a/survey/1', { method: 'POST', form: { revision: '0', wave: waveId, role: 'ux' } });
  expect((await send(`/company-a/waves/${waveId}`)).headers.get('Location')).toBe('/sign-in');
  const page = await (await owner(`/company-a/waves/${waveId}`)).text();
  expect(page).toContain('5 answers');
  expect(page).toContain('1 in progress, not counted');
  expect(page).toContain('I run several agents at once: 5 of 5');
  expect(page).toContain('Synthetic wish');
  const filtered = await (await owner(`/company-a/waves/${waveId}?role=ux`)).text();
  expect(filtered).not.toContain('Fewer than');
  expect(filtered).not.toContain('Synthetic wish');
  const both = await (await owner(`/company-a/waves/${waveId}?role=ux&role=developer`)).text();
  expect(both).toContain('5 answers from UX, Developer');
  expect(both).toMatch(/value="developer" checked/);
  expect(both).toContain('Synthetic wish');
  // Waves from v2 filter by office too.
  expect(page).toContain('name="office" value="group"');
  expect(page).toContain('5 answers · 5 without an office');
  const oslo = await (await owner(`/company-a/waves/${waveId}?office=oslo&role=developer`)).text();
  expect(oslo).toContain('0 answers from Oslo · Developer');
  expect(oslo).toMatch(/value="oslo" checked/);
  expect((await owner('/company-a/waves/00000000-0000-0000-0000-000000000000')).status).toBe(404);
});

test('the CSV has one row per submitted response, one column per answer, and is safe to open in a spreadsheet', async () => {
  const { owner, send, store } = setup();
  await groupWithWave(owner);
  const [key] = await store.keys('wave:company-a:');
  const waveId = key.split(':').pop()!;
  await store.set(`response:${waveId}:a`, { ...response({ role: 'developer', models: ['claude', 'gpt'], tools_other: 'Aider\nZed', wish: '=HYPERLINK("x"), with "quotes"' }), waveId });
  await store.set(`response:${waveId}:b`, { ...response({ role: 'ux' }, false), waveId });
  expect((await send(`/company-a/waves/${waveId}.csv`)).status).toBe(303);
  const download = await owner(`/company-a/waves/${waveId}.csv`);
  expect(download.headers.get('Content-Type')).toContain('text/csv');
  expect(download.headers.get('Content-Disposition')).toContain('attachment');
  const lines = (await download.text()).trimEnd().split('\r\n');
  expect(lines).toHaveLength(2);
  const header = lines[0].split(',');
  expect(header.slice(0, 4)).toEqual(['version', 'submitted', 'office', 'role']);
  expect(header).toContain('task_code');
  expect(header).toContain('models_other');
  expect(header.slice(-2)).toEqual(['wish', 'workplace']);
  expect(lines[1]).toStartWith('1,');
  expect(lines[1]).toContain(',developer,');
  expect(lines[1]).toContain('"claude; gpt"');
  expect(lines[1]).toContain('"Aider; Zed"');
  expect(lines[1]).toContain(`"'=HYPERLINK(""x""), with ""quotes"""`);
  // With drafts over half done included on the results page, the CSV link and file include them too.
  await store.set(`response:${waveId}:c`, { ...response({ office: 'oslo', role: 'ux', experience: 'lt3', context: 'own', frequency: 'daily', models: ['gpt'], model_choice: 'me', tools: ['cursor'], main_tool: 'cursor', autonomy: 'chat', pays: ['employer'], time_saved: 'some', blocker: 'none' }, false), waveId });
  expect(await (await owner(`/company-a/waves/${waveId}?drafts=half`)).text()).toContain(`href="/company-a/waves/${waveId}.csv?drafts=half"`);
  expect((await (await owner(`/company-a/waves/${waveId}.csv`)).text()).trimEnd().split('\r\n')).toHaveLength(2);
  const withDrafts = (await (await owner(`/company-a/waves/${waveId}.csv?drafts=half`)).text()).trimEnd().split('\r\n');
  expect(withDrafts).toHaveLength(3);
  expect(withDrafts[2]).toStartWith('1,,oslo,ux,');
});

test('other tools are counted per item, once per person, ignoring case', () => {
  const responses = [
    ...many(2, { tools: ['other'], tools_other: 'Aider\nZed' }),
    response({ tools: ['other'], tools_other: 'aider\nAIDER\nWarp' }),
  ];
  const tools = question(summarize(SURVEY_V1, responses), 'Models and tools', 'tools');
  expect(tools.kind === 'choice' && tools.others).toEqual(['Aider (3)', 'Zed (2)', 'Warp (1)']);
});

test('model splits average per provider over splits that add up, and by size across providers', () => {
  const responses = [
    ...many(3, { models: ['claude'], share_fable: '10', share_opus: '20', share_sonnet: '70' }),
    ...many(1, { models: ['claude', 'gpt'], share_sonnet: '100', 'share_gpt-terra': '100' }),
    response({ models: ['claude'], share_opus: '40' }),
  ];
  const shares = question(summarize(SURVEY_V1, responses), 'Models and tools', 'share');
  if (shares.kind !== 'shares') throw new Error('Expected a split.');
  expect(shares.answered).toBe(5);
  const providers = Object.fromEntries(shares.providers.map((provider) => [provider.label, [provider.answered, provider.tiers.filter((item) => item.users).map((item) => [item.label, item.average, item.users])]]));
  expect(providers).toEqual({
    'Anthropic Claude': [4, [['Fable', 8, 3], ['Opus', 15, 3], ['Sonnet', 78, 4]]],
    'OpenAI GPT': [1, [['GPT Terra', 100, 1]]],
  });
  expect(shares.sizes.map((item) => [item.label, item.average])).toEqual([['Largest', 6], ['Large', 12], ['Mid-size', 82], ['Small and fast', 0], ['Not sure which', 0]]);
});

test('filters apply on change, apart from closing the wave', async () => {
  const { owner, store } = setup();
  await groupWithWave(owner);
  const [key] = await store.keys('wave:company-a:');
  const page = await (await owner(`/company-a/waves/${key.split(':').pop()}`)).text();
  expect(page).toContain('elements/auto-submit');
  const filter = page.slice(page.indexOf('<auto-submit>'), page.indexOf('</auto-submit>'));
  expect(filter).toContain('name="role"');
  expect(filter).not.toContain('Close wave');
  expect(page).toContain('Close wave');
});

test('each office’s results download as a slide set', async () => {
  const { owner, store } = setup();
  await groupWithWave(owner);
  const [key] = await store.keys('wave:company-a:');
  const waveId = key.split(':').pop()!;
  for (const answers of [...many(3, { office: 'oslo', role: 'developer', autonomy: 'parallel', wish: 'Synthetic Oslo wish' }), ...many(2, { office: 'bergen', role: 'ux', wish: 'Synthetic Bergen wish' })]) {
    await store.set(`response:${waveId}:${answers.id}`, { ...answers, version: 2, waveId });
  }
  const page = await (await owner(`/company-a/waves/${waveId}`)).text();
  expect(page).toContain(`href="/company-a/waves/${waveId}/slides/oslo">Oslo (3)</a>`);
  expect(page).toContain('Stavanger (0)');
  expect(page).not.toContain(`/slides/stavanger"`);
  const slides = await owner(`/company-a/waves/${waveId}/slides/oslo`);
  expect(slides.status).toBe(200);
  const deck = await slides.text();
  expect(deck).toContain('<h1>Oslo</h1>');
  expect(deck).toContain('3 answers');
  expect(deck).toContain('I run several agents at once: 3 of 3');
  expect(deck).toContain('Synthetic Oslo wish');
  expect(deck).not.toContain('Synthetic Bergen wish');
  expect(deck).not.toContain('Which Variant office do you belong to?');
  expect(deck).toContain('elements/pdf-download');
  expect(deck).toContain(`href="/company-a/waves/${waveId}/slides/oslo.pdf" download="">Save as PDF</a>`);
  expect(page).toContain(`href="/company-a/waves/${waveId}/slides.zip" download="">Download all offices (PDF, zip)</a>`);

  const pdf = await owner(`/company-a/waves/${waveId}/slides/oslo.pdf`);
  expect(pdf.status).toBe(200);
  expect(pdf.headers.get('Content-Type')).toBe('application/pdf');
  expect(pdf.headers.get('Content-Disposition')).toContain(`attachment; filename*=UTF-8''Survey%20-%20`);
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');
  // A title slide plus at least the autonomy and wish slides, one page each.
  expect((new TextDecoder('latin1').decode(bytes).match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(2);
  expect((await owner(`/company-a/waves/${waveId}/slides/narnia.pdf`)).status).toBe(404);

  const zip = await owner(`/company-a/waves/${waveId}/slides.zip`);
  expect(zip.status).toBe(200);
  expect(zip.headers.get('Content-Type')).toBe('application/zip');
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(files).toSorted()).toEqual(['Bergen', 'Oslo'].map((office) => expect.stringMatching(new RegExp(` - ${office}\\.pdf$`))));
  for (const file of Object.values(files)) expect(new TextDecoder().decode(file.subarray(0, 5))).toBe('%PDF-');
  expect((await setup().send(`/company-a/waves/${waveId}/slides.zip`)).headers.get('Location')).toBe('/sign-in');
  expect((await setup().send(`/company-a/waves/${waveId}/slides/oslo.pdf`)).headers.get('Location')).toBe('/sign-in');

  expect((await owner(`/company-a/waves/${waveId}/slides/narnia`)).status).toBe(404);
  expect((await setup().send(`/company-a/waves/${waveId}/slides/oslo`)).headers.get('Location')).toBe('/sign-in');
});

test('answers in progress count when asked for, once over half the survey is answered', async () => {
  const half = { office: 'oslo', role: 'developer', experience: 'x', context: 'customer', frequency: 'x', task_code: 'default', models: ['claude'], model_choice: 'x', tools: ['cursor'], main_tool: 'cursor', autonomy: 'handoff', pays: ['employer'] };
  const responses = [...many(2, { office: 'oslo', role: 'developer', autonomy: 'parallel' }), response(half, false), response({ office: 'oslo', role: 'ux', autonomy: 'chat', models: [] }, false)];
  const v2 = (list: SurveyResponse[]) => list.map((item) => ({ ...item, version: 2 }));
  expect(summarize(SURVEY_V2, v2(responses))).toMatchObject({ n: 2, inProgress: 0 });
  expect(summarize(SURVEY_V2, v2(responses), { inProgress: true })).toMatchObject({ n: 3, inProgress: 1 });
  // Exactly half is not over half.
  const { pays: _pays, ...justHalf } = half;
  expect(summarize(SURVEY_V2, [response(justHalf, false)], { inProgress: true })).toMatchObject({ n: 0 });

  const { owner, store } = setup();
  await groupWithWave(owner);
  const [key] = await store.keys('wave:company-a:');
  const waveId = key.split(':').pop()!;
  for (const item of v2(responses)) await store.set(`response:${waveId}:${item.id}`, { ...item, waveId });
  const page = await (await owner(`/company-a/waves/${waveId}`)).text();
  expect(page).toContain('2 answers');
  expect(page).toContain('2 in progress, not counted');
  expect(page).toContain('Include those over half done (1)');
  const withDrafts = await (await owner(`/company-a/waves/${waveId}?drafts=half`)).text();
  expect(withDrafts).toContain('3 answers');
  expect(withDrafts).toContain('incl. 1 in progress over half done · 1 in progress, not counted');
  expect(withDrafts).toMatch(/value="half" checked/);
  expect(withDrafts).toContain(`/slides/oslo?drafts=half">Oslo (3)</a>`);
  const deck = await (await owner(`/company-a/waves/${waveId}/slides/oslo?drafts=half`)).text();
  expect(deck).toContain('3 answers (incl. 1 in progress)');
});
