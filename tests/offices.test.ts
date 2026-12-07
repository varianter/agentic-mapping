import { expect, test } from 'bun:test';
import { guessOffice } from '../server/domain/offices';
import type { SurveyResponse } from '../server/domain/waves';
import { groupWithWave, setup } from './helpers';

const minute = 60_000;
const T0 = Date.UTC(2026, 10, 20, 9);
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const response = (waveId: string, answers: SurveyResponse['answers'], createdAt: number, submitted = true): SurveyResponse => ({
  id: uuid(), waveId, version: 2, answers, createdAt: T0 + createdAt, updatedAt: T0 + createdAt, revision: 1, ...(submitted ? { submittedAt: T0 + createdAt } : {}),
});

test('a missing office is guessed from a free-text mention first, then from the answers started nearest in time', () => {
  const neighbours = [
    response('w', { office: 'bergen' }, 0),
    response('w', { office: 'bergen' }, 2 * minute),
    response('w', { office: 'bergen' }, 4 * minute),
    response('w', { office: 'oslo' }, 6 * minute),
    response('w', { office: 'oslo' }, 8 * minute),
    response('w', { office: 'oslo' }, 10 * 24 * 60 * minute),
  ];
  const named = response('w', { wish: 'More pairing in the Göteborg office' }, 3 * minute);
  expect(guessOffice(named, neighbours)).toEqual({ office: 'goteborg', reason: 'An answer mentions Göteborg.' });
  // Listed others count too, but a word that only contains a name doesn't.
  expect(guessOffice(response('w', { tools_other: 'Cursor\nSthlm wiki' }, 0), [])?.office).toBe('stockholm');
  expect(guessOffice(response('w', { wish: 'Osloish vibes' }, 0), [])).toBeNull();
  const quiet = response('w', { role: 'ux' }, 3 * minute);
  expect(guessOffice(quiet, [...neighbours, quiet])).toEqual({ office: 'bergen', reason: '3 of the 5 answers started nearest in time (within 5 minutes) are from Bergen.' });
  // Two offices named, or no clear majority nearby: no guess.
  const both = response('w', { wish: 'Oslo and Bergen should meet' }, 5 * minute);
  expect(guessOffice(both, [neighbours[0], neighbours[3]])).toBeNull();
  expect(guessOffice(quiet, [])).toBeNull();
});

test('admins set a missing office from the best guess; the answer keeps its status and nobody else can', async () => {
  const { owner, send, store } = setup();
  const slug = await groupWithWave(owner);
  const [key] = await store.keys(`wave:${slug}:`);
  const waveId = key.split(':').pop()!;
  const base = `/${slug}/waves/${waveId}`;
  const known = [0, 1, 2].map((i) => response(waveId, { office: 'trondheim', role: 'developer' }, i * minute));
  const missing = response(waveId, { role: 'ux', context: 'own', wish: 'Better tooling' }, 2 * minute);
  const draft = response(waveId, { role: 'developer' }, 30 * 24 * 60 * minute, false);
  for (const item of [...known, missing, draft]) await store.set(`response:${waveId}:${item.id}`, item);

  expect(await (await owner(base)).text()).toContain(`href="${base}/offices"`);
  expect((await send(`${base}/offices`)).headers.get('Location')).toBe('/sign-in');
  expect((await send(`${base}/offices/${missing.id}`, { method: 'POST', form: { office: 'oslo', revision: '1' } })).status).toBe(401);

  const page = await (await owner(`${base}/offices`)).text();
  expect(page).toContain('2 answers have no office');
  expect(page).toContain('Better tooling');
  expect(page).toContain('3 of the 3 answers started nearest in time (within 2 minutes) are from Trondheim.');
  expect(page).toMatch(new RegExp(`id="response-${missing.id}"[\\s\\S]*?<option value="trondheim" selected=""`));
  expect(page).toContain('In progress');

  // A stale revision or an unknown office is refused; the right one saves and takes the answer off the list.
  expect((await owner(`${base}/offices/${missing.id}`, { method: 'POST', form: { office: 'trondheim', revision: '7' } })).status).toBe(409);
  expect((await owner(`${base}/offices/${missing.id}`, { method: 'POST', form: { office: 'mars', revision: '1' } })).status).toBe(422);
  const saved = await owner(`${base}/offices/${missing.id}`, { method: 'POST', form: { office: 'trondheim', revision: '1' } });
  expect(saved.headers.get('Location')).toBe(`${base}/offices`);
  expect(await store.get(`response:${waveId}:${missing.id}`)).toMatchObject({ answers: { office: 'trondheim', role: 'ux', wish: 'Better tooling' }, submittedAt: missing.submittedAt, revision: 2 });
  expect(await (await owner(`${base}/offices`)).text()).toContain('1 answer has no office');
  expect(await (await owner(`${base}?office=trondheim`)).text()).toContain('4 answers from Trondheim');

  // Closed waves can still be corrected; unknown answers and waves that never asked are not found.
  expect((await owner(`${base}/close`, { method: 'POST', form: {} })).status).toBe(303);
  expect((await owner(`${base}/offices/${draft.id}`, { method: 'POST', form: { office: 'group', revision: '1' } })).status).toBe(303);
  expect(await store.get(`response:${waveId}:${draft.id}`)).toMatchObject({ answers: { office: 'group' } });
  expect(await store.get(`response:${waveId}:${draft.id}`)).not.toHaveProperty('submittedAt');
  expect(await (await owner(`${base}/offices`)).text()).toContain('Every answer has an office.');
  expect((await owner(`${base}/offices/${uuid()}`, { method: 'POST', form: { office: 'oslo', revision: '1' } })).status).toBe(404);
  await store.set(key, { ...(await store.get(key)), version: 1 });
  expect((await owner(`${base}/offices`)).status).toBe(404);
});
