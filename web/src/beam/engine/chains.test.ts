import { describe, expect, it } from 'vitest';
import chainOracle from './fixtures/chain_oracle.json';
import parity from './fixtures/parity.json';
import { groupCollinearBeams, pyFmt2, type Frame } from './chains';

type Case = { frames: Frame[]; chains: Record<string, string[]>; chain_order: string[] };
const cases: Record<string, Case> = {
  ...(parity.cases as unknown as Record<string, Case>),
  ...(chainOracle as unknown as Record<string, Case>),
};

describe('groupCollinearBeams', () => {
  it('chains match FPG for every case', () => {
    for (const [name, c] of Object.entries(cases)) {
      const got = Object.fromEntries(
        Object.entries(groupCollinearBeams(c.frames)).map(([k, v]) => [k, v.map((f) => f.Name)]),
      );
      expect(Object.keys(got), name).toEqual(c.chain_order);
      expect(got, name).toEqual(c.chains);
    }
  });

  it('isolates stepped beams and orders X lines top to bottom, then Y lines', () => {
    const b = (Name: string, Xi: number, Yi: number, Xj: number, Yj: number, Z: number): Frame =>
      ({ Name, Label: Name, Type: 'Beam', Xi, Yi, Zi: Z, Xj, Yj, Zj: Z });
    const out = groupCollinearBeams([
      b('a', 0, 0, 5, 0, 3), b('b', 0, 4, 5, 4, 3), b('c', 0, 0, 0, 4, 3), b('d', 5, 0, 8, 0, 2),
    ]);
    expect(Object.keys(out)).toEqual([
      'Grid Y=4.00m (Horizontal) [1 Spans: b to b]',
      'Grid Y=0.00m (Horizontal) [1 Spans: a to a]',
      'Grid X=0.00m (Vertical) [1 Spans: c to c]',
      'Standalone Beam d (Elevation Z: 2.00m to 2.00m)',
    ]);
  });
});

describe('Label fallback', () => {
  it('uses Name when Label is missing (FPG: info.get("Label", name))', () => {
    const f: Frame = { Name: 'B7', Type: 'Beam', Xi: 0, Yi: 0, Zi: 3, Xj: 5, Yj: 0, Zj: 3 };
    const g: Frame = { ...f, Name: 'B8', Zi: 2, Zj: 2 };
    expect(Object.keys(groupCollinearBeams([f, { ...f, Name: 'B9', Xi: 0, Yi: 4, Xj: 5, Yj: 4 }, g]))).toContain(
      'Standalone Beam B8 (Elevation Z: 2.00m to 2.00m)',
    );
    expect(Object.keys(groupCollinearBeams([f]))).toEqual(['Grid Y=0.00m (Horizontal) [1 Spans: B7 to B7]']);
  });
});

describe('pyFmt2', () => {
  it('rounds the binary value half-to-even like Python', () => {
    expect(pyFmt2(0.125)).toBe('0.12');
    expect(pyFmt2(0.375)).toBe('0.38');
    expect(pyFmt2(2.675)).toBe('2.67');
    expect(pyFmt2(-0.0)).toBe('-0.00');
    expect(pyFmt2(3)).toBe('3.00');
  });
});
