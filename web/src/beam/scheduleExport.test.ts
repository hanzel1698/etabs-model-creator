import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { cases } from './engine/fixtures/parityCases';
import { modelOf } from './engine/fixtures/parityModel';
import { scheduleRows, namingOf } from './schedule';
import { scheduleWorkbook } from './scheduleExport';
import { DEFAULT_BEAM_DESIGN_SETTINGS } from '../model/types';
import { getProvAst } from './engine/rebar';

describe('beam schedule workbook', () => {
  const naming = namingOf(DEFAULT_BEAM_DESIGN_SETTINGS);
  const m = modelOf(cases.rule13_continuity);

  it('round-trips through xlsx with FPG sheets, notations and areas', async () => {
    const wb = await scheduleWorkbook(m, 'L1', naming, 'Demo', '2026-12-09 12:00:00');
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await wb.xlsx.writeBuffer());
    expect(back.worksheets.map((w) => w.name)).toEqual(['Beam Schedule', 'Beam Schedule for checking', 'Rebar Checking', 'Legend']);

    const rows = scheduleRows(m, ['L1'], naming);
    expect(rows.length).toBeGreaterThan(1);
    const s = back.getWorksheet('Beam Schedule')!;
    expect(s.getCell('A1').value).toBe('Demo - L1 - Beam Schedule');
    expect(s.getCell('K1').value).toBe('Generated: 2026-12-09 12:00:00');
    expect(s.getRow(2).getCell(14).value).toBe('Anchorage Review (20d)');
    rows.forEach((r, i) => {
      expect(s.getCell(3 + i, 1).value).toBe(r.notation);
      expect(s.getCell(3 + i, 2).value).toBe(r.width);
      expect(s.getCell(3 + i, 4).value).toBe(r.top[0]);
      expect(s.getCell(3 + i, 13).value).toBe(r.legs);
    });

    // checking: two rows a notation, the second the provided areas; notation merged over both
    const c = back.getWorksheet('Beam Schedule for checking')!;
    expect(c.getCell(3, 1).value).toBe(rows[0].notation);
    expect(c.getCell(4, 1).isMerged).toBe(true);
    expect(c.getCell(4, 4).value).toBeCloseTo(getProvAst(rows[0].top[0]), 1);

    // rebar checking: a line header then three rows per beam
    const r = back.getWorksheet('Rebar Checking')!;
    expect(String(r.getCell(2, 1).value)).toMatch(/^BEAM LINE: /);
    expect(r.getCell(3, 3).value).toMatch(/^B\d+/);
    const beamRows = (r.rowCount - 1 - [...Array(r.rowCount).keys()].filter((i) => String(r.getCell(i + 1, 1).value ?? '').startsWith('BEAM LINE')).length) / 3;
    expect(beamRows).toBe(m.beams.length);
  });

  it('marks flagged notations amber with FPG\'s review text', async () => {
    const m2 = modelOf(cases.mid_over_cap);
    const wb = await scheduleWorkbook(m2, 'L1', naming, 'Demo', 'now');
    const s = wb.getWorksheet('Beam Schedule')!;
    const i = scheduleRows(m2, ['L1'], naming).findIndex((r) => r.review.length);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(s.getCell(3 + i, 14).value).toBe('⚠ Review joint anchorage (bar dia > 20d column limit)');
    expect((s.getCell(3 + i, 1).fill as any).fgColor.argb).toBe('FFFEF3C7');
    const r = wb.getWorksheet('Rebar Checking')!;
    const notes = [...Array(r.rowCount).keys()].map((k) => String(r.getCell(k + 1, 16).value ?? '')).filter((v) => v.startsWith('⚠'));
    expect(notes).toHaveLength(1);
  });
});
