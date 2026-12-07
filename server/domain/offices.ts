import { listItems } from './fields';
import { OFFICES } from './survey';
import type { SurveyResponse } from './waves';

// A best guess at the office of an answer given before the survey asked for one, for an admin to confirm. Two
// signals, strongest first: a free-text answer naming exactly one office, then the office most of the answers
// started nearest in time belong to (the survey link is usually shared office by office). Never stored as a guess:
// the admin picks the office, and only that is saved.
export type OfficeGuess = { office: string; reason: string };

const ALIASES: Record<string, string[]> = {
  oslo: ['oslo'],
  bergen: ['bergen'],
  trondheim: ['trondheim'],
  stavanger: ['stavanger'],
  stockholm: ['stockholm', 'sthlm'],
  goteborg: ['göteborg', 'goteborg', 'gothenburg'],
  linkoping: ['linköping', 'linkoping'],
  group: ['variant group', 'variant-gruppen', 'variantgruppen'],
};
const NEIGHBOURS = 5;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = Object.entries(ALIASES).map(([office, names]) => ({ office, pattern: new RegExp(`(?<!\\p{L})(${names.map(escape).join('|')})(?!\\p{L})`, 'iu') }));

export const officeOf = (response: SurveyResponse) => {
  const value = response.answers.office;
  return typeof value === 'string' && value ? value : '';
};
const label = (office: string) => OFFICES.find((item) => item.value === office)?.label ?? office;

// Every free text in the answers: text questions, "Other" fields and listed others.
const texts = (response: SurveyResponse) => Object.values(response.answers)
  .flatMap((value) => [value].flat())
  .filter((value): value is string => typeof value === 'string')
  .flatMap((value) => (value.includes('\n') ? listItems(value) : [value]));

const span = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 120) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`;
};

// `others`: the wave's other responses; those with an office are the neighbours.
export function guessOffice(response: SurveyResponse, others: SurveyResponse[]): OfficeGuess | null {
  const named = new Set(texts(response).flatMap((text) => mentions.filter(({ pattern }) => pattern.test(text)).map(({ office }) => office)));
  if (named.size === 1) {
    const [office] = named;
    return { office, reason: `An answer mentions ${label(office)}.` };
  }
  const nearest = others
    .filter((other) => other.id !== response.id && officeOf(other))
    .map((other) => ({ office: officeOf(other), distance: Math.abs(other.createdAt - response.createdAt) }))
    .toSorted((a, b) => a.distance - b.distance)
    .slice(0, NEIGHBOURS);
  if (!nearest.length) return null;
  const counts = new Map<string, number>();
  for (const { office } of nearest) counts.set(office, (counts.get(office) ?? 0) + 1);
  const [office, count] = [...counts].toSorted((a, b) => b[1] - a[1])[0];
  if (count * 2 <= nearest.length) return null;
  const within = span(Math.max(...nearest.map((item) => item.distance)));
  return { office, reason: `${count} of the ${nearest.length} ${nearest.length === 1 ? 'answer' : 'answers'} started nearest in time (within ${within}) ${count === 1 ? 'is' : 'are'} from ${label(office)}.` };
}
