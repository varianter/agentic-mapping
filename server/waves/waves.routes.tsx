import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Group } from '../domain/groups';
import { waveSchema } from '../domain/schemas';
import { OFFICES, surveyFor } from '../domain/survey';
import { halfDone, summarize, toCsv } from '../domain/surveyResults';
import { countOpened, createWave, defaultWaveName, getWave, listResponses, listWaves, setWaveStatus, upgradeWave, type Wave, type WaveResult } from '../domain/waves';
import { requireAdmin } from '../framework/auth';
import type { AppEnv } from '../framework/env';
import { formAction } from '../framework/formAction';
import { resolveGroup } from '../framework/group';
import type { Store } from '../store';
import { ResultsPage } from './results.view';
import { SlidesPage } from './slides.view';
import { WavesPage, type WaveRow } from './waves.view';

// The survey's waves in one group, mounted at `/:group/waves`: open, close and reopen them, and their results.
const groupOf = (c: Context<AppEnv>) => c.get('group') as Group;

async function rows(c: Context<AppEnv>): Promise<WaveRow[]> {
  const store = c.get('store');
  const waves = await listWaves(store, groupOf(c).slug);
  return Promise.all(waves.map(async (wave) => {
    const responses = await listResponses(store, wave.id);
    const submitted = responses.filter((response) => response.submittedAt).length;
    return { wave, opened: await countOpened(store, wave.id), submitted, drafts: responses.length - submitted };
  }));
}

const page = async (c: Context<AppEnv>) => ({ rows: await rows(c), origin: c.get('origin'), defaultName: defaultWaveName() });

const create = formAction({
  schema: waveSchema,
  loader: async (c: Context<AppEnv>) => ({ group: groupOf(c) }),
  page,
  onSubmit: async (c, { name }, { group }) => {
    const created = await createWave(c.get('store'), group.slug, name);
    return created.ok ? { redirect: `/${group.slug}/waves` } : { formError: created.error, status: 409 };
  },
  view: WavesPage,
});

const change = (to: (store: Store, wave: Wave) => Promise<WaveResult>) => formAction({
  schema: z.strictObject({}),
  loader: async (c) => {
    const wave = await getWave(c.get('store'), groupOf(c).slug, c.req.param('id'));
    return wave ? { group: groupOf(c), wave } : c.notFound();
  },
  page,
  onSubmit: async (c, _data, { group, wave }: { group: Group; wave: Wave }) => {
    const changed = await to(c.get('store'), wave);
    return changed.ok ? { redirect: `/${group.slug}/waves` } : { formError: changed.error, status: 409 };
  },
  view: ({ wave: _wave, ...props }) => <WavesPage {...props} />,
});

// Results: submitted answers, `?office=` and `?role=` (repeatable) for some offices' and roles', and
// `?drafts=half` to count answers in progress that are over half done.
async function results(c: Context<AppEnv>) {
  const store = c.get('store');
  const group = groupOf(c);
  const wave = await getWave(store, group.slug, c.req.param('id'));
  if (!wave) return c.notFound();
  const responses = await listResponses(store, wave.id);
  const roles = (c.req.queries('role') ?? []).filter(Boolean);
  const offices = (c.req.queries('office') ?? []).filter(Boolean);
  const inProgress = withDrafts(c);
  const survey = surveyFor(wave.version);
  const summary = summarize(survey, responses, { roles, offices, inProgress });
  const perOffice = asksOffice(wave) ? OFFICES.map((office) => ({ ...office, n: summarize(survey, responses, { offices: [office.value], inProgress }).n })) : [];
  const drafts = responses.filter((response) => !response.submittedAt);
  return c.render(<ResultsPage group={group} wave={wave} roles={roles} offices={offices} withDrafts={inProgress} opened={await countOpened(store, wave.id)} drafts={drafts.length} halfDone={drafts.filter((response) => halfDone(survey, response)).length} perOffice={perOffice} {...summary} />);
}

const withDrafts = (c: Context<AppEnv>) => c.req.query('drafts') === 'half';
const asksOffice = (wave: Wave) => surveyFor(wave.version).steps.some((step) => step.questions.some((question) => question.name === 'office'));

// One office's results as printable 16:9 slides; 404 for an unknown office or a wave that never asked for one.
async function slides(c: Context<AppEnv>) {
  const store = c.get('store');
  const group = groupOf(c);
  const wave = await getWave(store, group.slug, c.req.param('id'));
  const office = OFFICES.find((item) => item.value === c.req.param('office'));
  if (!wave || !office || !asksOffice(wave)) return c.notFound();
  const summary = summarize(surveyFor(wave.version), await listResponses(store, wave.id), { offices: [office.value], inProgress: withDrafts(c) });
  return c.render(<SlidesPage group={group} wave={wave} office={office} withDrafts={withDrafts(c)} date={new Date().toISOString().slice(0, 10)} {...summary} />);
}

async function csv(c: Context<AppEnv>) {
  const store = c.get('store');
  const group = groupOf(c);
  const wave = await getWave(store, group.slug, (c.req.param('file') ?? '').slice(0, -'.csv'.length));
  if (!wave) return c.notFound();
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Survey - ${group.name} - ${wave.name}.csv`)}`);
  return c.body(toCsv(surveyFor(wave.version), await listResponses(store, wave.id)));
}

export const waveRoutes = new Hono<AppEnv>()
  .use(requireAdmin, resolveGroup)
  .on(['GET', 'POST'], '/', create)
  .get('/:file{[0-9a-fA-F-]{36}\\.csv}', csv)
  .get('/:id', results)
  .get('/:id/slides/:office', slides)
  .post('/:id/close', change((store, wave) => setWaveStatus(store, wave, 'closed')))
  .post('/:id/reopen', change((store, wave) => setWaveStatus(store, wave, 'open')))
  .post('/:id/upgrade', change(upgradeWave));
