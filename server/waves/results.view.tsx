import type { Group } from '../domain/groups';
import { type QuestionResult, type Section, type Share, type Tally } from '../domain/surveyResults';
import { OFFICES, phrase, ROLES, surveyFor, type Option, type Subject } from '../domain/survey';
import type { Wave } from '../domain/waves';
import { asset } from '../framework/assets';
import { Layout } from '../shell/Layout';

// `perOffice`: submitted answers per office, for the slide set links (empty for waves that never asked).
export type ResultsProps = { group: Group; wave: Wave; roles: string[]; offices: string[]; withDrafts: boolean; n: number; noOffice: number; inProgress: number; opened: number; drafts: number; halfDone: number; sections: Section[]; perOffice: (Option & { n: number })[] };

export const percent = (count: number, of: number) => (of ? Math.round((count / of) * 100) : 0);

// One bar per option, in the questionnaire's order: the scales are ordered, so sorting by count would hide that.
export function Bars({ tallies, of }: { tallies: Tally[]; of: number }) {
  return (
    <ul class="results-bars">
      {tallies.map((item) => (
        <li>
          <span class="results-label">{item.label}</span>
          <progress max={of || 1} value={item.count} aria-label={`${item.label}: ${item.count} of ${of}`}>{`${percent(item.count, of)}%`}</progress>
          <span class="results-count">{`${percent(item.count, of)}% · ${item.count}`}</span>
        </li>
      ))}
    </ul>
  );
}

export function Shares({ shares, label }: { shares: Share[]; label: string }) {
  return (
    <ul class="results-bars" aria-label={label}>
      {shares.map((item) => (
        <li>
          <span class="results-label">{item.label}</span>
          <progress max="100" value={item.average} aria-label={`${item.label}: ${item.average}% of use on average`}>{`${item.average}%`}</progress>
          <span class="results-count">{`${item.average}% · ${item.users}`}</span>
        </li>
      ))}
    </ul>
  );
}

function Result({ result, subject }: { result: QuestionResult; subject: Subject }) {
  const prompt = phrase(result.question.prompt, subject);
  if (result.kind === 'text') {
    return (
      <section class="survey-question results-question">
        <h3 class="survey-prompt">{prompt}</h3>
        {result.answers.length ? <ul class="results-texts">{result.answers.map((answer) => <li>{answer}</li>)}</ul> : <p class="hint">No answers.</p>}
      </section>
    );
  }
  if (result.kind === 'shares') {
    return (
      <section class="survey-question results-question">
        <h3 class="survey-prompt">{prompt}</h3>
        <p class="hint">Average share of each provider’s use · how many use it. Only splits that add up to 100% count.</p>
        {result.answered ? (
          <>
            <h4 class="results-subhead">{`By size of model, across providers · ${result.answered} splits`}</h4>
            <Shares shares={result.sizes} label="By size of model" />
            {result.providers.map((provider) => (
              <>
                <h4 class="results-subhead">{`${provider.label} · ${provider.answered} ${provider.answered === 1 ? 'split' : 'splits'}`}</h4>
                <Shares shares={provider.tiers} label={provider.label} />
              </>
            ))}
          </>
        ) : <p class="hint">No splits yet.</p>}
      </section>
    );
  }
  if (result.kind === 'matrix') {
    return (
      <section class="survey-question results-question">
        <h3 class="survey-prompt">{prompt}</h3>
        <div class="results-table">
          <table>
            <thead><tr><th scope="col"><span class="visually-hidden">Statement</span></th>{result.rows[0]?.tallies.map((item) => <th scope="col">{item.label}</th>)}<th scope="col">Answers</th></tr></thead>
            <tbody>
              {result.rows.map((row) => (
                <tr>
                  <th scope="row">{row.label}</th>
                  {row.tallies.map((item) => <td data-share={Math.min(4, Math.ceil(percent(item.count, row.answered) / 25))}>{row.answered ? `${percent(item.count, row.answered)}%` : '–'}</td>)}
                  <td>{row.answered}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }
  return (
    <section class="survey-question results-question">
      <h3 class="survey-prompt">{prompt}</h3>
      <p class="hint">{`${result.answered} answered${result.multi ? ' · several choices each, so shares add up to more than 100%' : ''}`}</p>
      <Bars tallies={result.tallies} of={result.answered} />
      {result.others.length > 0 && <p class="hint">{`Other: ${result.others.join(' · ')}`}</p>}
    </section>
  );
}

const labels = (options: Option[], values: string[]) => values.map((value) => options.find((item) => item.value === value)?.label ?? value).join(', ');

// One filter: tick none for everyone.
function Filter({ legend, name, options, picked }: { legend: string; name: string; options: Option[]; picked: string[] }) {
  return (
    <fieldset>
      <legend class="lbl">{legend} <span class="hint">(none for everyone)</span></legend>
      <div class="chips">
        {options.map((item) => <label class="chip"><input type="checkbox" name={name} value={item.value} checked={picked.includes(item.value)} /><span>{item.label}</span></label>)}
      </div>
    </fieldset>
  );
}

// A wave's results for interviewers: submitted answers only, filterable by offices (from v2) and roles.
// The filters apply as soon as one is ticked (<auto-submit>); closing the wave sits apart, by its status.
export function ResultsPage({ group, wave, roles, offices, withDrafts, n, noOffice, inProgress, opened, drafts, halfDone, sections, perOffice }: ResultsProps) {
  const base = `/${group.slug}/waves/${wave.id}`;
  const asksOffice = surveyFor(wave.version).steps.some((step) => step.questions.some((question) => question.name === 'office'));
  const from = [labels(OFFICES, offices), labels(ROLES, roles)].filter(Boolean).join(' · ');
  const open = wave.status === 'open';
  const left = drafts - inProgress;
  const draftNote = [inProgress && `incl. ${inProgress} in progress over half done`, left && `${left} in progress, not counted`].filter(Boolean).join(' · ');
  return (
    <Layout title={`Results · ${wave.name}`} scripts={['elements/auto-submit.js']}>
      <main class="groups-page results-page">
        <header class="groups-head">
          <img src={asset('img/variant-logo-dark.svg')} alt="Variant" width="101" height="24" />
          <h1>{wave.name} <span class="pill" data-variant={wave.status}>{open ? 'Open' : 'Closed'}</span></h1>
          <p id="results-count">{`${group.name}: ${n} ${n === 1 ? 'answer' : 'answers'}${from ? ` from ${from}` : ''}${noOffice ? ` · ${noOffice} without an office` : ''}${draftNote ? ` · ${draftNote}` : ''}${from ? '' : ` · ${opened} opened the survey`}.`}</p>
        </header>

        <form method="post" action={`${base}/${open ? 'close' : 'reopen'}`} class="results-status">
          <p class="hint">{open ? 'The survey link takes answers while the wave is open.' : 'The survey link takes no answers while the wave is closed.'}</p>
          <button type="submit" class="btn" data-variant={open ? 'danger' : 'small'}>{open ? 'Close wave' : 'Reopen wave'}</button>
        </form>

        <section class="results-tools" aria-label="Filter and download">
          <auto-submit>
            <form method="get" action={base} class="results-filter">
              {asksOffice && <Filter legend="Office" name="office" options={OFFICES} picked={offices} />}
              <Filter legend="Role" name="role" options={ROLES} picked={roles} />
              <fieldset>
                <legend class="lbl">In progress</legend>
                <label class="chip"><input type="checkbox" name="drafts" value="half" checked={withDrafts} /><span>{`Include those over half done (${halfDone})`}</span></label>
              </fieldset>
              <button type="submit" class="btn results-filter-submit" data-variant="small">Filter</button>
            </form>
          </auto-submit>
          <div class="results-downloads">
            {asksOffice && <a class="btn" data-variant="small" href={`${base}/offices`} id="offices-link">Set missing offices</a>}
            <a class="btn" data-variant="small" href={`${base}.csv${withDrafts ? '?drafts=half' : ''}`} download>Download CSV</a>
            {perOffice.length > 0 && (
              <nav class="results-slides" aria-labelledby="results-slides-label">
                <span class="lbl" id="results-slides-label">Slides per office</span>
                <ul>
                  {perOffice.map((office) => (
                    <li>{office.n
                      ? <a href={`${base}/slides/${office.value}${withDrafts ? '?drafts=half' : ''}`}>{`${office.label} (${office.n})`}</a>
                      : <span class="hint">{`${office.label} (0)`}</span>}</li>
                  ))}
                </ul>
                {perOffice.some((office) => office.n) && <a class="btn" data-variant="small" href={`${base}/slides.zip${withDrafts ? '?drafts=half' : ''}`} download>Download all offices (PDF, zip)</a>}
              </nav>
            )}
          </div>
        </section>

        {sections.map((section) => (
          <section class="results-section" aria-label={section.title}>
            <h2>{section.title} <span class="hint">{`${section.n} ${section.n === 1 ? 'answer' : 'answers'}`}</span></h2>
            {section.questions.map((result) => <Result result={result} subject={section.subject} />)}
          </section>
        ))}

        <nav class="groups-foot" aria-label="More">
          <a href={`/${group.slug}/waves`}>All waves</a>
          <a href="/groups">All groups</a>
        </nav>
      </main>
    </Layout>
  );
}
