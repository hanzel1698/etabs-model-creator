import { describe, expect, it } from 'vitest';
import parity from './fixtures/parity.json';
import { groupCollinearBeams, pyFmt2, type Frame } from './chains';

const cases = parity.cases as unknown as Record<string, { frames: Frame[]; chains: Record<string, string[]>; chain_order: string[] }>;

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

describe('pyFmt2', () => {
  it('rounds the binary value half-to-even like Python', () => {
    expect(pyFmt2(0.125)).toBe('0.12');
    expect(pyFmt2(0.375)).toBe('0.38');
    expect(pyFmt2(2.675)).toBe('2.67');
    expect(pyFmt2(-0.0)).toBe('-0.00');
    expect(pyFmt2(3)).toBe('3.00');
  });
});
