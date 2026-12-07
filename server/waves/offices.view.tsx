import type { Group } from '../domain/groups';
import type { OfficeGuess } from '../domain/offices';
import { labelOf, OFFICES, surveyFor, type Question } from '../domain/survey';
import type { SurveyResponse, Wave } from '../domain/waves';
import { asset } from '../framework/assets';
import type { FormState } from '../framework/formAction';
import { Layout } from '../shell/Layout';

export type OfficeRow = { response: SurveyResponse; guess: OfficeGuess | null; done: number };

// Minutes matter here: answers started together often came from the same office's link.
const when = (time: number) => `${new Date(time).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

// What helps place a person: who they are, and anything they wrote in their own words.
function Clues({ wave, response }: { wave: Wave; response: SurveyResponse }) {
  const questions = surveyFor(wave.version).steps.flatMap((step) => step.questions);
  const pick = (name: string) => questions.find((question) => question.name === name) as Question | undefined;
  const one = (name: string) => {
    const question = pick(name);
    const value = response.answers[name];
    return question && typeof value === 'string' && value ? labelOf(question, value) : '';
  };
  const about = [one('role'), one('experience'), one('context'), one('industry')].filter(Boolean);
  const written = Object.entries(response.answers)
    .filter(([name, value]) => typeof value === 'string' && value.trim() && (name.endsWith('_other') || pick(name)?.kind === 'text'))
    .map(([, value]) => (value as string).trim());
  return (
    <>
      {about.length > 0 && <p class="hint">{about.join(' · ')}</p>}
      {written.length > 0 && <ul class="results-texts">{written.map((text) => <li>{text}</li>)}</ul>}
    </>
  );
}

// Answers without an office, one form each, the best guess picked in advance. Saving one takes it off the list.
export function OfficesPage({ group, wave, rows, response: failed, form }: { group: Group; wave: Wave; rows: OfficeRow[]; response?: SurveyResponse; form: FormState }) {
  const base = `/${group.slug}/waves/${wave.id}`;
  return (
    <Layout title={`Offices · ${wave.name}`}>
      <main class="groups-page results-page">
        <header class="groups-head">
          <img src={asset('img/variant-logo-dark.svg')} alt="Variant" width="101" height="24" />
          <h1>{`Offices · ${wave.name}`}</h1>
          <p id="offices-count">{rows.length ? `${rows.length} ${rows.length === 1 ? 'answer has' : 'answers have'} no office. Check the guess, change it if you know better, and save.` : 'Every answer has an office.'}</p>
        </header>

        {form.formError && <p class="form-error" role="alert">{form.formError}</p>}

        {rows.length > 0 && (
          <ul class="group-list" id="office-list" aria-label="Answers without an office">
            {rows.map(({ response, guess, done }, i) => {
              const picked = failed?.id === response.id && typeof form.values.office === 'string' ? form.values.office : guess?.office ?? '';
              return (
                <li id={`response-${response.id}`}>
                  <div class="group-row-head">
                    <h2>{`Answer ${i + 1}`} <span class="pill" data-variant={response.submittedAt ? 'open' : 'closed'}>{response.submittedAt ? 'Submitted' : `In progress, ${done}% done`}</span></h2>
                    <p class="hint">{`Started ${when(response.createdAt)}`}</p>
                  </div>
                  <Clues wave={wave} response={response} />
                  <form method="post" action={`${base}/offices/${response.id}`} class="office-pick">
                    <input type="hidden" name="revision" value={String(response.revision)} />
                    <div class="survey-select">
                      <label class="lbl" for={`office-${response.id}`}>Office</label>
                      <select id={`office-${response.id}`} name="office" required>
                        <option value="" selected={!picked}>Choose an office</option>
                        {OFFICES.map((office) => <option value={office.value} selected={office.value === picked}>{office.label}</option>)}
                      </select>
                    </div>
                    <p class="hint">{guess ? `Guess: ${guess.reason}` : 'No guess: nothing in the answer or its timing points to an office.'}</p>
                    <button type="submit" class="btn" data-variant="small">Save office</button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}

        <nav class="groups-foot" aria-label="More">
          <a href={base}>Results</a>
          <a href={`/${group.slug}/waves`}>All waves</a>
        </nav>
      </main>
    </Layout>
  );
}
