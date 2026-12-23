import { describe, expect, it } from 'vitest';
import { flowThrough } from '../lib/flow';
import { PRESETS } from '../lib/presets';
import { Sim } from '../lib/sim';
import { box, open, run } from './helpers';

const flow = (s: Sim) =>
  flowThrough(
    s,
    s.roomStats(0.1).map((r) => ({ id: r.id, area: r.area }))
  );

describe('air flow bookkeeping', () => {
  // These examples were the worst offenders when flow was read from cell centres: out/in ran from 0.5 to 4.7.
  for (const id of ['sameside', 'flat', 'fanfix', 'tube'])
    it(`as much air leaves the house as enters it: ${id}`, () => {
      const s = new Sim(120, 80),
        p = PRESETS.plan.find((q) => q.id === id)!;
      p.build(s);
      s.setWind(p.speed, p.deg);
      s.resetFlow();
      run(s, 90); // pressure in a nearly closed room needs over a minute to settle; before that a few per cent are still missing
      const f = flow(s),
        inn = f.openings.reduce((a, o) => a + o.inflow, 0),
        out = f.openings.reduce((a, o) => a + o.outflow, 0);
      expect(inn).toBeGreaterThan(0);
      expect(out / inn).toBeGreaterThan(0.97);
      expect(out / inn).toBeLessThan(1.03);
    });

  it('air changes hardly depend on the cell size', () => {
    // The same 15 x 10 m room with two 2 m windows on a 30 x 20 m board, drawn with 0.5 m and 0.25 m cells.
    const ach = [2, 4].map((k) => {
      const s = new Sim(30 * k, 20 * k);
      s.cellSize = 1 / k;
      s.setWind(3, 270);
      const x0 = 7.5 * k,
        x1 = 22.5 * k - 1,
        y0 = 5 * k;
      box(s, x0, y0, x1, 15 * k - 1);
      open(s, x0, y0 + 4 * k, x0, y0 + 6 * k - 1);
      open(s, x1, y0 + 4 * k, x1, y0 + 6 * k - 1);
      s.rebuild();
      s.resetFlow();
      run(s, 60);
      return flow(s).rooms[0].ach;
    });
    expect(ach[0] / ach[1]).toBeGreaterThan(0.75);
    expect(ach[0] / ach[1]).toBeLessThan(1.33);
  });
});
