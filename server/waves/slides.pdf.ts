import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import { phrase, type Subject } from '../domain/survey';
import type { QuestionResult, Tally } from '../domain/surveyResults';
import { percent } from './results.view';
import { answered, chunks, short, TEXTS_PER_SLIDE, type SlidesProps } from './slides.view';

// One office's slides as a real PDF, drawn on the server with PDFKit: the same slides as the HTML deck, one 16:9
// page each, so "Save as PDF" downloads a file instead of going through the print dialog. Sizes follow the
// HTML deck, where 1cqi is 1% of the slide's width.
const W = 960;
const H = 540;
const CQI = W / 100;
const PAD_X = 5 * CQI;
const PAD_Y = 4 * CQI;
const INNER = W - 2 * PAD_X;
const COLOR = { yellow: '#FFD42F', ink: '#282828', white: '#FFFFFF', paper: '#F2F2F2', grey: '#4D4D4D', logo: '#222424' };
const REGULAR = 'Helvetica';
const BOLD = 'Helvetica-Bold';

// Never called. Vercel's file tracer resolves packages with the browser conditions, while Bun loads their `node`
// builds, so those files would be missing from the deployed function and every request would fail to start. Literal
// imports of the node builds make the tracer bundle them. Keep in step with the packages' `exports`/`imports` on upgrades.
export const vercelTraceHints = () => [
  import('../../node_modules/pdfkit/js/pdfkit.node.mjs'),
  import('../../node_modules/fontkit/dist/node/index.js'),
  import('../../node_modules/png-js/lib/png-js.js'),
  import('../../node_modules/unicode-trie/lib/zlib/node.js'),
  import('../../node_modules/unicode-properties/binaryTrie.node.js'),
  import('../../node_modules/brotli/dec/dictionary-data.js'),
  import('../../node_modules/fflate/esm/index.mjs'),
];

type Doc = InstanceType<typeof PDFDocument>;
type Bar = { label: string; value: number; max: number; count: string };

// The built-in PDF fonts cover Windows-1252 only: keep its characters, turn other spaces and dashes into plain
// ones and drop the rest (emoji, other scripts) rather than print boxes.
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const clean = (text: string) => text.normalize('NFC')
  .replace(/[ -   ]/g, ' ')
  .replace(/[‐-‒−]/g, '-')
  .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, (char) => (WIN_ANSI_EXTRA.includes(char) ? char : ''))
  .replace(/[ \t]+\n/g, '\n');

// The Variant logo, drawn from the same SVG the pages use.
let logoPaths: string[] | undefined;
const logo = async () => (logoPaths ??= [...(await Bun.file(resolve(import.meta.dir, '../../public/img/variant-logo-dark.svg')).text()).matchAll(/\sd="([^"]+)"/g)].map(([, d]) => d));

function frame(doc: Doc, { eyebrow, title, note }: { eyebrow: string; title: string; note?: string }) {
  doc.addPage();
  let y = PAD_Y;
  doc.font(BOLD).fontSize(1.3 * CQI).fillColor(COLOR.grey).text(clean(eyebrow).toUpperCase(), PAD_X, y, { width: INNER, characterSpacing: 0.5, lineBreak: false, ellipsis: true });
  y = doc.y + 1.2 * CQI;
  doc.font(BOLD).fontSize(3 * CQI).fillColor(COLOR.ink).text(clean(title), PAD_X, y, { width: INNER, lineGap: 0 });
  y = doc.y + 1.2 * CQI;
  if (note) {
    doc.font(REGULAR).fontSize(1.35 * CQI).fillColor(COLOR.grey).text(clean(note), PAD_X, y, { width: INNER });
    y = doc.y + 1.2 * CQI;
  }
  return y + CQI;
}

// Rows of label, bar and count, shrunk until they fit above `bottom`.
function bars(doc: Doc, items: Bar[], top: number, bottom = H - PAD_Y) {
  const label = INNER * 0.34;
  const count = INNER * 0.12;
  const gap = 1.2 * CQI;
  const track = INNER - label - count - 2 * gap;
  let size = 1.45 * CQI;
  const heights = (at: number) => items.map((item) => Math.max(doc.font(REGULAR).fontSize(at).heightOfString(clean(item.label), { width: label }), 1.3 * CQI));
  while (size > 8 && heights(size).reduce((sum, h) => sum + h, 0) + (items.length - 1) * 0.7 * CQI > bottom - top) size -= 0.5;
  let y = top;
  heights(size).forEach((height, i) => {
    const item = items[i];
    doc.font(REGULAR).fontSize(size).fillColor(COLOR.ink).text(clean(item.label), PAD_X, y, { width: label });
    const barHeight = Math.min(1.3 * CQI, size * 0.9);
    const barY = y + (height - barHeight) / 2;
    const x = PAD_X + label + gap;
    doc.roundedRect(x, barY, track, barHeight, barHeight / 2).fill(COLOR.paper);
    const filled = item.max ? (track * Math.min(item.value, item.max)) / item.max : 0;
    if (filled > 0) {
      const width = Math.max(filled, barHeight);
      doc.lineWidth(1.5).roundedRect(x + 0.75, barY + 0.75, width - 1.5, barHeight - 1.5, (barHeight - 1.5) / 2).fillAndStroke(COLOR.yellow, COLOR.ink);
    }
    doc.font(REGULAR).fontSize(size).fillColor(COLOR.grey).text(item.count, PAD_X + INNER - count, y + (height - doc.currentLineHeight()) / 2, { width: count, align: 'right', lineBreak: false });
    y += height + 0.7 * CQI;
  });
  return y;
}

const tallyBars = (tallies: Tally[], of: number): Bar[] => tallies.map((item) => ({ label: item.label, value: item.count, max: of || 1, count: `${percent(item.count, of)}% · ${item.count}` }));

// A statement per row, the share of each answer per cell, shaded in quarters like the results page.
function matrix(doc: Doc, result: Extract<QuestionResult, { kind: 'matrix' }>, top: number) {
  const rows = result.rows.filter((row) => row.answered);
  const columns = [...(result.rows[0]?.tallies.map((item) => item.label) ?? []), 'Answers'];
  const head = INNER * 0.3;
  const spacing = 0.35 * CQI;
  const cell = (INNER - head - spacing * columns.length) / columns.length;
  const shade = ['', '#FFF4CB', '#FFEA97', '#FFDF63', COLOR.yellow];
  let size = 1.3 * CQI;
  const measure = (at: number) => {
    const header = Math.max(...columns.map((column) => doc.font(BOLD).fontSize(at * 0.88).heightOfString(clean(column), { width: cell - 4 })));
    const heights = rows.map((row) => Math.max(doc.font(REGULAR).fontSize(at).heightOfString(clean(row.label), { width: head - 4 }), at) + 2 * 0.4 * CQI);
    return { header, heights, total: header + spacing + heights.reduce((sum, h) => sum + h + spacing, 0) };
  };
  let sized = measure(size);
  while (size > 7 && sized.total > H - PAD_Y - top) sized = measure((size -= 0.5));
  doc.font(BOLD).fontSize(size * 0.88).fillColor(COLOR.grey);
  columns.forEach((column, i) => {
    const text = clean(column);
    doc.text(text, PAD_X + head + spacing + i * (cell + spacing), top + sized.header - doc.heightOfString(text, { width: cell - 4 }), { width: cell - 4, align: 'center' });
  });
  let y = top + sized.header + spacing;
  rows.forEach((row, r) => {
    const height = sized.heights[r];
    doc.font(REGULAR).fontSize(size).fillColor(COLOR.ink).text(clean(row.label), PAD_X, y + (height - doc.heightOfString(clean(row.label), { width: head - 4 })) / 2, { width: head - 4 });
    const cells = [...row.tallies.map((item) => ({ text: `${percent(item.count, row.answered)}%`, share: Math.min(4, Math.ceil(percent(item.count, row.answered) / 25)) })), { text: String(row.answered), share: -1 }];
    cells.forEach(({ text, share }, i) => {
      const x = PAD_X + head + spacing + i * (cell + spacing);
      if (share >= 0) doc.roundedRect(x, y, cell, height, 0.6 * CQI).fill(share ? shade[share] : COLOR.paper);
      doc.font(REGULAR).fontSize(size).fillColor(share < 0 ? COLOR.grey : COLOR.ink).text(text, x, y + (height - doc.currentLineHeight()) / 2, { width: cell, align: 'center', lineBreak: false });
    });
    y += height + spacing;
  });
}

// Quotes with a yellow rule on the left, shrunk until they fit.
function quotes(doc: Doc, answers: string[], top: number) {
  const indent = 1.4 * CQI + 0.4 * CQI;
  const width = INNER - indent;
  const gap = 1.2 * CQI;
  const texts = answers.map((answer) => clean(short(answer)).trim() || '…');
  let size = 1.6 * CQI;
  const heights = (at: number) => texts.map((text) => doc.font(REGULAR).fontSize(at).heightOfString(text, { width, lineGap: at * 0.4 }));
  while (size > 8 && heights(size).reduce((sum, h) => sum + h + gap, -gap) > H - PAD_Y - top) size -= 0.5;
  let y = top;
  heights(size).forEach((height, i) => {
    doc.rect(PAD_X, y, 0.4 * CQI, height).fill(COLOR.yellow);
    doc.font(REGULAR).fontSize(size).fillColor(COLOR.ink).text(texts[i], PAD_X + indent, y, { width, lineGap: size * 0.4 });
    y += height + gap;
  });
}

function question(doc: Doc, result: QuestionResult, subject: Subject, eyebrow: string) {
  const title = phrase(result.question.prompt, subject);
  if (result.kind === 'text') {
    const pages = chunks(result.answers, TEXTS_PER_SLIDE);
    pages.forEach((answers, i) => {
      const top = frame(doc, { eyebrow, title, note: `${result.answers.length} ${result.answers.length === 1 ? 'answer' : 'answers'}${pages.length > 1 ? ` · ${i + 1} of ${pages.length}` : ''}` });
      quotes(doc, answers, top);
    });
  } else if (result.kind === 'shares') {
    const top = frame(doc, { eyebrow, title, note: `By size of model, across providers · ${result.answered} ${result.answered === 1 ? 'split' : 'splits'} · average share of use · how many use it` });
    bars(doc, result.sizes.map((item) => ({ label: item.label, value: item.average, max: 100, count: `${item.average}% · ${item.users}` })), top);
  } else if (result.kind === 'matrix') {
    matrix(doc, result, frame(doc, { eyebrow, title }));
  } else {
    const top = frame(doc, { eyebrow, title, note: `${result.answered} answered${result.multi ? ' · several choices each' : ''}` });
    const other = result.others.length ? clean(`Other: ${result.others.slice(0, 8).join(' · ')}`).replace(/\s+/g, ' ') : '';
    const reserve = other ? doc.font(REGULAR).fontSize(1.35 * CQI).heightOfString(other, { width: INNER }) + 1.2 * CQI : 0;
    const end = bars(doc, tallyBars(result.tallies, result.answered), top, H - PAD_Y - reserve);
    if (other) doc.font(REGULAR).fontSize(1.35 * CQI).fillColor(COLOR.grey).text(other, PAD_X, end + 0.5 * CQI, { width: INNER });
  }
}

async function titleSlide(doc: Doc, { group, wave, office, n, inProgress, date }: SlidesProps) {
  doc.addPage();
  doc.rect(0, 0, W, H).fill(COLOR.yellow);
  const title = clean(office.label);
  const lead = clean(`${wave.name} · State of AI`);
  const note = clean(`${group.name} · ${n} ${n === 1 ? 'answer' : 'answers'}${inProgress ? ` (incl. ${inProgress} in progress)` : ''} · ${date}`);
  const logoWidth = 12 * CQI;
  const logoHeight = (logoWidth * 24) / 101;
  const heights = [
    logoHeight + 4 * CQI,
    doc.font(BOLD).fontSize(7 * CQI).heightOfString(title, { width: INNER, lineGap: -0.15 * 7 * CQI }),
    doc.font(REGULAR).fontSize(2.6 * CQI).heightOfString(lead, { width: INNER }),
    doc.font(REGULAR).fontSize(1.35 * CQI).heightOfString(note, { width: INNER }),
  ];
  let y = Math.max(PAD_Y, (H - heights.reduce((sum, h) => sum + h, 0) - 3 * 1.6 * CQI) / 2);
  doc.save().translate(PAD_X, y).scale(logoWidth / 101);
  for (const d of await logo()) doc.path(d).fill(COLOR.logo);
  doc.restore();
  y += heights[0] + 1.6 * CQI;
  doc.font(BOLD).fontSize(7 * CQI).fillColor(COLOR.ink).text(title, PAD_X, y, { width: INNER, lineGap: -0.15 * 7 * CQI });
  y += heights[1] + 1.6 * CQI;
  doc.font(REGULAR).fontSize(2.6 * CQI).text(lead, PAD_X, y, { width: INNER });
  y += heights[2] + 1.6 * CQI;
  doc.font(REGULAR).fontSize(1.35 * CQI).text(note, PAD_X, y, { width: INNER });
}

// The deck as PDF bytes: a title slide, then one slide per answered question; the office question is left out.
export async function slidesPdf(props: SlidesProps): Promise<Uint8Array> {
  const { group, wave, office, sections } = props;
  const doc = new PDFDocument({
    size: [W, H], margin: 0, autoFirstPage: false, pdfVersion: '1.7', displayTitle: true, lang: 'en',
    info: { Title: clean(`Survey - ${group.name} - ${wave.name} - ${office.label}`), Author: 'Variant', Subject: 'State of AI', Creator: 'Agentic mapping' },
  });
  const parts: Uint8Array[] = [];
  doc.on('data', (part: Uint8Array) => parts.push(part));
  const done = new Promise<void>((resolveDone, reject) => { doc.on('end', resolveDone); doc.on('error', reject); });
  await titleSlide(doc, props);
  for (const section of sections.filter((item) => item.n)) {
    for (const result of section.questions.filter((item) => item.question.name !== 'office' && answered(item))) {
      question(doc, result, section.subject, `${section.title} · ${office.label}`);
    }
  }
  doc.end();
  await done;
  return Buffer.concat(parts);
}
