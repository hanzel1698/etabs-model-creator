// The Beam Schedule workbook of one story, as FPG's build_master_workbook (excel.py): Beam Schedule,
// Beam Schedule for checking, Rebar Checking, Legend. Styling follows FPG's openpyxl code.
import type { Workbook, Worksheet, Font, Fill, Borders, Alignment } from 'exceljs';
import type { Model } from '../model/types';
import { catalogue, designStory } from './design';
import { getProvAst, getStirrupArea } from './engine/rebar';
import type { NamingOptions } from './engine/notations';
import { scheduleRows } from './schedule';

const argb = (hex: string) => ({ argb: `FF${hex}` });
const solid = (hex: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: argb(hex) });
const HDR_FILL = solid('2E4057'),
  HDR_FONT: Partial<Font> = { name: 'Calibri', size: 11, bold: true, color: argb('FFFFFF') },
  BODY_FONT: Partial<Font> = { name: 'Calibri', size: 11 },
  ALIGN: Partial<Alignment> = { horizontal: 'center', vertical: 'middle', wrapText: true },
  thin = { style: 'thin' as const, color: argb('CCCCCC') },
  BORDER: Partial<Borders> = { left: thin, right: thin, top: thin, bottom: thin },
  AMBER = solid('FEF3C7'),
  BEAM_FILL = solid('DBEAFE');
const REVIEW = '⚠ Review joint anchorage (bar dia > 20d column limit)';
const SCHED_HEADERS = ['Beam Notation', 'Width (mm)', 'Depth (mm)', 'Top Left', 'Top Middle', 'Top Right', 'Bottom Left', 'Bottom Middle', 'Bottom Right', 'Stirrup Left', 'Stirrup Middle', 'Stirrup Right', 'No. of Legs', 'Anchorage Review (20d)'];
const r1 = (x: number) => Math.round(x * 10) / 10;

/** One row of cells, styled; '' leaves the cell empty, as FPG writes None. */
function put(ws: Worksheet, row: number, vals: (string | number)[], font: Partial<Font>, fill?: Fill, height = 20) {
  ws.getRow(row).height = height;
  vals.forEach((v, i) => {
    const c = ws.getCell(row, i + 1);
    if (v !== '') c.value = v;
    c.font = font;
    c.alignment = ALIGN;
    c.border = BORDER;
    if (fill) c.fill = fill;
  });
}

/** FPG: each column as wide as its longest text + 4, at least 12, at most 50 (`skip` texts don't count). */
function fitColumns(ws: Worksheet, n: number, from: number, skip = (_: string) => false) {
  for (let c = 1; c <= n; c++) {
    let len = 0;
    for (let r = from; r <= ws.rowCount; r++) {
      const s = String(ws.getCell(r, c).value ?? '');
      if (!skip(s)) len = Math.max(len, s.length);
    }
    ws.getColumn(c).width = Math.min(Math.max(len + 4, 12), 50);
  }
}

function titled(ws: Worksheet, title: string, when: string) {
  ws.getRow(1).height = 35;
  ws.mergeCells(1, 1, 1, 10);
  Object.assign(ws.getCell(1, 1), { value: title, font: { name: 'Calibri', size: 14, bold: true, color: argb('1E3A5F') }, alignment: { horizontal: 'left', vertical: 'middle' } });
  ws.mergeCells(1, 11, 1, 13);
  Object.assign(ws.getCell(1, 11), { value: `Generated: ${when}`, font: { name: 'Calibri', size: 9.5, italic: true, color: argb('555555') }, alignment: { horizontal: 'right', vertical: 'middle' } });
  put(ws, 2, SCHED_HEADERS, HDR_FONT, HDR_FILL, 28);
}

/** `when` is FPG's "YYYY-MM-DD HH:MM:SS" generation stamp. */
export async function scheduleWorkbook(m: Model, story: string, naming: NamingOptions, modelName: string, when: string): Promise<Workbook> {
  const ExcelJS = (await import('exceljs')).default; // loaded on export only: it is large
  const wb = new ExcelJS.Workbook();
  const rows = scheduleRows(m, [story], naming);
  const cat = catalogue(m.beamDesign);
  const cells = (r: (typeof rows)[number]) => [r.notation, r.width, r.depth, ...r.top, ...r.bottom, ...r.stirrups, r.legs, r.review.length ? REVIEW : ''];

  const ws = wb.addWorksheet('Beam Schedule');
  titled(ws, `${modelName} - ${story} - Beam Schedule`, when);
  rows.forEach((r, i) => put(ws, 3 + i, cells(r), BODY_FONT, r.review.length ? AMBER : undefined, 22));
  fitColumns(ws, SCHED_HEADERS.length, 2);

  // for checking: each notation over two rows, the second the steel areas its bars provide
  const wc = wb.addWorksheet('Beam Schedule for checking');
  titled(wc, `${modelName} - ${story} - Beam Schedule for Checking`, when);
  rows.forEach((r, i) => {
    const row = 3 + 2 * i,
      fill = r.review.length ? AMBER : undefined;
    put(wc, row, cells(r), BODY_FONT, fill);
    const areas = [...[...r.top, ...r.bottom].map((b) => r1(getProvAst(b, cat))), ...r.stirrups.map((s) => r1(getStirrupArea(`${s} ${r.legs}`)))];
    put(wc, row + 1, ['', '', '', ...areas, '', ''], { name: 'Calibri', size: 10, italic: true, color: argb('1E3A5F') }, fill);
    for (const c of [1, 2, 3, 13, 14]) wc.mergeCells(row, c, row + 1, c);
  });
  fitColumns(wc, SCHED_HEADERS.length, 2);

  // rebar checking: per beam line, each beam as bars / required areas / provided areas
  const H = ['Unique No', 'Beam Label', 'Beam Notation', 'Width (mm)', 'Depth (mm)', 'Top Left', 'Top Middle', 'Top Right', 'Bottom Left', 'Bottom Middle', 'Bottom Right', 'Stirrup Left', 'Stirrup Middle', 'Stirrup Right', 'No. of Legs', 'Anchorage Review (20d)'];
  const wr = wb.addWorksheet('Rebar Checking');
  put(wr, 1, H, HDR_FONT, HDR_FILL, 28);
  const d = designStory(m, story, naming);
  const nameOf = (id: string) => d.naming?.beamNames.get(id) ?? d.results[id]?.Label ?? id;
  const num = (s: string) => Number(s.match(/\d+/g)?.at(-1) ?? 0);
  let row = 2;
  for (const [line, frames] of Object.entries(d.chains)) {
    const beams = frames.filter((f) => f.Type === 'Beam');
    if (!beams.length) continue;
    wr.mergeCells(row, 1, row, H.length);
    put(wr, row, H.map(() => ''), { name: 'Calibri', size: 11, bold: true, color: argb('1E3A5F') }, solid('E6EEF8'), 24);
    Object.assign(wr.getCell(row, 1), { value: `BEAM LINE: ${line.toUpperCase()}`, alignment: { horizontal: 'left', vertical: 'middle', indent: 1 } });
    row++;
    for (const f of [...beams].sort((a, b) => num(nameOf(a.Name)) - num(nameOf(b.Name)))) {
      const r = d.results[f.Name];
      const bars = ['TopRebar', 'BotRebar'].flatMap((k) => ['i', 'mid', 'j'].map((p) => String(r[`${k}_${p}`] ?? '')));
      const stir = ['i', 'mid', 'j'].map((p) => String(r[`Stirrup_${p}`] ?? '#8@100 2L'));
      const split = stir.map((s) => s.trim().split(/\s+/));
      const flagged = !!r.AnchorageReviewFlag;
      // EMC's beam name stands in for both ETABS's unique name and its label
      put(wr, row, [f.Label ?? f.Name, f.Label ?? f.Name, nameOf(f.Name), r.Width, r.Depth, ...bars, ...split.map((p) => p[0] ?? '#8@100'),
        split.some((p) => p[1] === '3L') ? '3L' : '2L', flagged ? `⚠ ${(r.AnchorageReviewNotes ?? []).join('; ')}` : ''], BODY_FONT, flagged ? AMBER : undefined);
      const req = ['TopArea', 'BotArea', 'ShearArea'].flatMap((k) => ['i', 'mid', 'j'].map((p) => r1(r[`${k}_${p}`] ?? 0)));
      put(wr, row + 1, ['', '', '', '', '', ...req, '', ''], { name: 'Calibri', size: 10, italic: true, color: argb('7F8C8D') });
      const prov = [...bars.map((b) => r1(getProvAst(b, cat))), ...stir.map((s) => r1(getStirrupArea(s)))];
      put(wr, row + 2, ['', '', '', '', '', ...prov, '', ''], { name: 'Calibri', size: 10, bold: true, color: argb('1E3A5F') });
      row += 3;
    }
  }
  fitColumns(wr, H.length, 1, (s) => s.startsWith('BEAM LINE:'));

  const wl = wb.addWorksheet('Legend');
  const legend: [string, Partial<Font>, Fill?][] = [
    ['Concrete Reinforcement Design Legend', { bold: true, name: 'Arial', size: 11 }],
    ['Blue rows = Beams', { name: 'Arial', size: 9 }, BEAM_FILL],
    ['', {}],
    ['Reinforcement Area Abbreviations:', { bold: true, name: 'Arial', size: 9 }],
    ['Ast = Required longitudinal reinforcement area (mm²)', {}],
    ['Top Ast = Flexural reinforcement required at top of beam cross-section', {}],
    ['Bot Ast = Flexural reinforcement required at bottom of beam cross-section', {}],
    ['Shear Ast = Required shear reinforcement area per unit length (mm²/m)', {}],
  ];
  legend.forEach(([s, font, fill], i) => {
    if (!s) return;
    const c = wl.getCell(i + 1, 1);
    c.value = s;
    c.font = font;
    if (fill) c.fill = fill;
  });
  return wb;
}
