import { describe, expect, it } from 'vitest';
import { blockage, BLOCKAGE_MAX, flowThrough } from '../lib/flow';
import { house, run } from './helpers';

const areas = (s: ReturnType<typeof house>) => s.roomStats(0.1).map((r) => ({ id: r.id, area: r.area }));

describe('flow through openings', () => {
  it('a cross-ventilated room has air changes, and what comes in goes out', () => {
    const s = house('cross');
    run(s, 60);
    const f = flowThrough(s, areas(s));
    expect(f.openings).toHaveLength(2);
    expect(f.rooms).toHaveLength(1);
    expect(f.rooms[0].ach).toBeGreaterThan(5);
    const inn = f.openings.reduce((a, o) => a + o.inflow, 0),
      out = f.openings.reduce((a, o) => a + o.outflow, 0);
    expect(out / inn).toBeGreaterThan(0.97);
    expect(out / inn).toBeLessThan(1.03);
  });

  it('a sealed room reports nothing', () => {
    const s = house('sealed');
    run(s, 20);
    const f = flowThrough(s, areas(s));
    expect(f.openings).toHaveLength(0);
    expect(f.rooms).toHaveLength(0);
  });

  it('cross ventilation moves more air than windows on one side', () => {
    const a = house('cross'),
      b = house('same');
    run(a, 60);
    run(b, 60);
    expect(flowThrough(a, areas(a)).rooms[0].ach).toBeGreaterThan(flowThrough(b, areas(b)).rooms[0].ach);
  });

  it('says how much of the board the drawing blocks across the wind', () => {
    const s = house('sealed'); // 60 x 40 cells on a 120 x 80 board
    expect(blockage(s)).toBeCloseTo(0.5);
    expect(blockage(s)).toBeGreaterThan(BLOCKAGE_MAX);
    s.setWind(3, 0);
    expect(blockage(s)).toBeCloseTo(0.5);
    s.setWind(0, 0);
    expect(blockage(s)).toBe(0);
    s.setWind(3, 270);
    s.cell.fill(0);
    s.rebuild();
    expect(blockage(s)).toBe(0);
  });
});
