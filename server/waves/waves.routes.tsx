import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Group } from '../domain/groups';
import { guessOffice, officeOf } from '../domain/offices';
import { officeSchema, waveSchema } from '../domain/schemas';
import { answeredShare, OFFICES, surveyFor } from '../domain/survey';
import { halfDone, summarize, toCsv } from '../domain/surveyResults';
import { countOpened, createWave, defaultWaveName, getResponse, getWave, listResponses, listWaves, setOffice, setWaveStatus, upgradeWave, type Wave, type WaveResult } from '../domain/waves';
import { requireAdmin } from '../framework/auth';
import type { AppEnv } from '../framework/env';
import { formAction } from '../framework/formAction';
import { resolveGroup } from '../framework/group';
import type { Store } from '../store';
import { OfficesPage, type OfficeRow } from './offices.view';
import { ResultsPage } from './results.view';
import { SlidesPage, type SlidesProps } from './slides.view';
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

// One office's results as 16:9 slides; null for an unknown office or a wave that never asked for one.
async function slideDecks(c: Context<AppEnv>, offices: typeof OFFICES): Promise<SlidesProps[] | null> {
  const store = c.get('store');
  const group = groupOf(c);
  const wave = await getWave(store, group.slug, c.req.param('id'));
  if (!wave || !offices.length || !asksOffice(wave)) return null;
  const survey = surveyFor(wave.version);
  const responses = await listResponses(store, wave.id);
  const date = new Date().toISOString().slice(0, 10);
  return offices.map((office) => ({ group, wave, office, withDrafts: withDrafts(c), date, ...summarize(survey, responses, { offices: [office.value], inProgress: withDrafts(c) }) }));
}

const officeParam = (c: Context<AppEnv>) => OFFICES.filter((item) => item.value === (c.req.param('office') ?? c.req.param('file')?.slice(0, -'.pdf'.length)));
// File names without path separators or characters Windows refuses, also inside the zip.
const deckName = ({ group, wave, office }: SlidesProps) => `Survey - ${group.name} - ${wave.name} - ${office.label}`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-');
const attachment = (c: Context<AppEnv>, type: string, name: string) => {
  c.header('Content-Type', type);
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
};

async function slides(c: Context<AppEnv>) {
  const [deck] = (await slideDecks(c, officeParam(c))) ?? [];
  return deck ? c.render(<SlidesPage {...deck} />) : c.notFound();
}

// PDFs are drawn by PDFKit, loaded on first use: if it can't load where the app runs, only the PDF downloads fail
// (and the slides page falls back to printing), never the whole app.
const pdf = () => import('./slides.pdf');

// The same slides as a PDF drawn on the server, downloaded instead of printed.
async function slidesFile(c: Context<AppEnv>) {
  const [deck] = (await slideDecks(c, officeParam(c))) ?? [];
  if (!deck) return c.notFound();
  const { slidesPdf } = await pdf();
  const file = await slidesPdf(deck);
  attachment(c, 'application/pdf', `${deckName(deck)}.pdf`);
  return c.body(file);
}

// Every office with answers in one download: a zip with one PDF per office.
async function allSlides(c: Context<AppEnv>) {
  const decks = (await slideDecks(c, OFFICES))?.filter((deck) => deck.n);
  if (!decks?.length) return c.notFound();
  const [{ slidesPdf }, { zipSync }] = await Promise.all([pdf(), import('fflate')]);
  const files = Object.fromEntries(await Promise.all(decks.map(async (deck) => [`${deckName(deck)}.pdf`, [await slidesPdf(deck), { level: 0 }] as const])));
  attachment(c, 'application/zip', `${deckName({ ...decks[0], office: { value: 'all', label: 'Offices' } })}.zip`);
  return c.body(zipSync(files));
}

// Answers without an office, each with a best guess for the admin to confirm or change; 404 for a wave that never asked.
const officeWave = async (c: Context<AppEnv>) => {
  const wave = await getWave(c.get('store'), groupOf(c).slug, c.req.param('id'));
  return wave && asksOffice(wave) ? wave : null;
};

async function officeRows(store: Store, wave: Wave): Promise<OfficeRow[]> {
  const responses = await listResponses(store, wave.id);
  const survey = surveyFor(wave.version);
  return responses.filter((response) => !officeOf(response)).map((response) => ({
    response, guess: guessOffice(response, responses), done: Math.round(answeredShare(survey, response.answers) * 100),
  }));
}

async function officesPage(c: Context<AppEnv>) {
  const wave = await officeWave(c);
  if (!wave) return c.notFound();
  return c.render(<OfficesPage group={groupOf(c)} wave={wave} rows={await officeRows(c.get('store'), wave)} form={{ values: {}, fieldErrors: {}, saved: false }} />);
}

const assignOffice = formAction({
  schema: officeSchema,
  loader: async (c) => {
    const wave = await officeWave(c);
    const response = wave && await getResponse(c.get('store'), wave.id, c.req.param('response'));
    return wave && response ? { group: groupOf(c), wave, response } : c.notFound();
  },
  page: async (c, { wave }) => ({ rows: await officeRows(c.get('store'), wave) }),
  onSubmit: async (c, { office, revision }, { group, wave, response }) => {
    const saved = await setOffice(c.get('store'), response, office, revision);
    return saved.ok ? { redirect: `/${group.slug}/waves/${wave.id}/offices` } : { formError: 'This answer changed since the page was loaded. Check it again and save.', status: 409 };
  },
  view: OfficesPage,
});

async function csv(c: Context<AppEnv>) {
  const store = c.get('store');
  const group = groupOf(c);
  const wave = await getWave(store, group.slug, (c.req.param('file') ?? '').slice(0, -'.csv'.length));
  if (!wave) return c.notFound();
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Survey - ${group.name} - ${wave.name}.csv`)}`);
  return c.body(toCsv(surveyFor(wave.version), await listResponses(store, wave.id), { inProgress: withDrafts(c) }));
}

export const waveRoutes = new Hono<AppEnv>()
  .use(requireAdmin, resolveGroup)
  .on(['GET', 'POST'], '/', create)
  .get('/:file{[0-9a-fA-F-]{36}\\.csv}', csv)
  .get('/:id', results)
  .get('/:id/slides.zip', allSlides)
  .get('/:id/slides/:file{[a-z]+\\.pdf}', slidesFile)
  .get('/:id/slides/:office', slides)
  .get('/:id/offices', officesPage)
  .post('/:id/offices/:response', assignOffice)
  .post('/:id/close', change((store, wave) => setWaveStatus(store, wave, 'closed')))
  .post('/:id/reopen', change((store, wave) => setWaveStatus(store, wave, 'open')))
  .post('/:id/upgrade', change(upgradeWave));
