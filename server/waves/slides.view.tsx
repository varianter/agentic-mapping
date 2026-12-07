import type { Group } from '../domain/groups';
import type { QuestionResult, Section } from '../domain/surveyResults';
import { phrase, type Option, type Subject } from '../domain/survey';
import type { Wave } from '../domain/waves';
import { asset } from '../framework/assets';
import { Layout } from '../shell/Layout';
import { Bars, percent, Shares } from './results.view';

export type SlidesProps = { group: Group; wave: Wave; office: Option; withDrafts: boolean; n: number; inProgress: number; sections: Section[]; date: string };

// Free text goes on as many slides as it takes, a few answers each, and long answers are cut short.
export const TEXTS_PER_SLIDE = 6;
const TEXT_LENGTH = 280;
export const short = (text: string) => (text.length > TEXT_LENGTH ? `${text.slice(0, TEXT_LENGTH - 1).trimEnd()}…` : text);
export const chunks = <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

export const answered = (result: QuestionResult) => (result.kind === 'text' ? result.answers.length > 0
  : result.kind === 'matrix' ? result.rows.some((row) => row.answered) : result.answered > 0);

function Slide({ eyebrow, title, note, children }: { eyebrow: string; title: string; note?: string; children: unknown }) {
  return (
    <section class="slide" aria-label={title}>
      <p class="slide-eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      {note && <p class="slide-note">{note}</p>}
      <div class="slide-body">{children}</div>
    </section>
  );
}

// One question as one or more slides: the same charts as the results page, sized to the slide.
function QuestionSlides({ result, subject, eyebrow }: { result: QuestionResult; subject: Subject; eyebrow: string }) {
  const title = phrase(result.question.prompt, subject);
  if (result.kind === 'text') {
    const pages = chunks(result.answers, TEXTS_PER_SLIDE);
    return (
      <>
        {pages.map((answers, i) => (
          <Slide eyebrow={eyebrow} title={title} note={`${result.answers.length} ${result.answers.length === 1 ? 'answer' : 'answers'}${pages.length > 1 ? ` · ${i + 1} of ${pages.length}` : ''}`}>
            <ul class="slide-quotes">{answers.map((answer) => <li>{short(answer)}</li>)}</ul>
          </Slide>
        ))}
      </>
    );
  }
  if (result.kind === 'shares') {
    return (
      <Slide eyebrow={eyebrow} title={title} note={`By size of model, across providers · ${result.answered} ${result.answered === 1 ? 'split' : 'splits'} · average share of use · how many use it`}>
        <Shares shares={result.sizes} label="By size of model" />
      </Slide>
    );
  }
  if (result.kind === 'matrix') {
    return (
      <Slide eyebrow={eyebrow} title={title}>
        <div class="results-table">
          <table>
            <thead><tr><th scope="col"><span class="visually-hidden">Statement</span></th>{result.rows[0]?.tallies.map((item) => <th scope="col">{item.label}</th>)}<th scope="col">Answers</th></tr></thead>
            <tbody>
              {result.rows.filter((row) => row.answered).map((row) => (
                <tr>
                  <th scope="row">{row.label}</th>
                  {row.tallies.map((item) => <td data-share={Math.min(4, Math.ceil(percent(item.count, row.answered) / 25))}>{`${percent(item.count, row.answered)}%`}</td>)}
                  <td>{row.answered}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Slide>
    );
  }
  return (
    <Slide eyebrow={eyebrow} title={title} note={`${result.answered} answered${result.multi ? ' · several choices each' : ''}`}>
      <Bars tallies={result.tallies} of={result.answered} />
      {result.others.length > 0 && <p class="slide-note">{`Other: ${result.others.slice(0, 8).join(' · ')}`}</p>}
    </Slide>
  );
}

// One office's results in a wave as 16:9 slides: a title slide, then one slide per answered question. "Save as PDF"
// downloads the same deck drawn on the server (`slides.pdf.ts`); if that fails, it opens the print dialog, which
// prints one slide per page. The office question itself is left out.
export function SlidesPage({ group, wave, office, withDrafts, n, inProgress, sections, date }: SlidesProps) {
  const base = `/${group.slug}/waves/${wave.id}`;
  return (
    <Layout title={`Slides · ${office.label} · ${wave.name}`} scripts={['elements/pdf-download.js']}>
      <main class="slides-page">
        <nav class="slides-bar" aria-label="Slides">
          <a href={`${base}?office=${office.value}${withDrafts ? '&drafts=half' : ''}`}>{`Back to results`}</a>
          <pdf-download data-title={`Survey - ${group.name} - ${wave.name} - ${office.label}`}>
            <a class="btn" data-variant="primary" href={`${base}/slides/${office.value}.pdf${withDrafts ? '?drafts=half' : ''}`} download>Save as PDF</a>
          </pdf-download>
          <p class="hint">Downloads the slides as a PDF, one slide per page.</p>
        </nav>

        <section class="slide slide-title" aria-label="Title">
          <img src={asset('img/variant-logo-dark.svg')} alt="Variant" width="101" height="24" />
          <h1>{office.label}</h1>
          <p class="slide-lead">{`${wave.name} · State of AI`}</p>
          <p class="slide-note">{`${group.name} · ${n} ${n === 1 ? 'answer' : 'answers'}${inProgress ? ` (incl. ${inProgress} in progress)` : ''} · ${date}`}</p>
        </section>

        {sections.filter((section) => section.n).map((section) => section.questions
          .filter((result) => result.question.name !== 'office' && answered(result))
          .map((result) => <QuestionSlides result={result} subject={section.subject} eyebrow={`${section.title} · ${office.label}`} />))}
      </main>
    </Layout>
  );
}
