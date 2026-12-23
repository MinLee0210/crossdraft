// What a drawing, a saved project and a test result must keep: doors, physics settings, and one unchanged design per test.
import { describe, expect, it } from 'vitest';
import type { Engine } from '../lib/engine';
import { T_DOOR, T_OPEN } from '../lib/sim';
import { boot, ev, px } from './engine.helpers';

const doors = (e: Engine): number => e.sim.cell.reduce((n, t) => n + (t === T_DOOR ? 1 : 0), 0);
/** Presses the current tool on a cell of the active board. */
function press(e: Engine, cx: number, cy: number): void {
  const h = e.sim.cellSize,
    [x, y] = px(e, e.cur.wx + (cx + 0.5) * h, e.cur.wy + (cy + 0.5) * h);
  (e as any).pointerDown(ev(x, y));
  (e as any).endDrag();
}
function shutOneDoor(e: Engine): number {
  const c = e.sim.cell.indexOf(T_OPEN);
  e.setTool('door');
  press(e, (c % e.sim.S) - 1, Math.floor(c / e.sim.S) - 1);
  const n = doors(e);
  expect(n).toBeGreaterThan(0);
  return n;
}

describe('closed doors', () => {
  it('survive undo and redo of another edit', () => {
    const e = boot(),
      n = shutOneDoor(e),
      rooms = e.sim.rooms.length;
    e.setTool('wall');
    press(e, 2, 2);
    e.undo();
    expect(doors(e)).toBe(n);
    expect(e.sim.rooms.length).toBe(rooms);
    e.redo();
    expect(doors(e)).toBe(n);
  });

  it('survive a reload, a copy of the board and a share code', () => {
    const e = boot(),
      n = shutOneDoor(e);
    e.persistNow();
    expect(doors(boot())).toBe(n);
    e.exportCode();
    const code = e.getSnapshot().codeText;
    e.duplicateBoard();
    expect(doors(e)).toBe(n);
    const f = boot();
    f.resetProject();
    expect(doors(f)).toBe(0);
    f.setCodeText(code);
    f.importCode();
    expect(doors(f)).toBe(n);
  });
});

describe('physics settings', () => {
  it('are saved with the project, including the fan swing', () => {
    const e = boot();
    e.setPhys('gain', 60);
    e.setPhys('fanSpeed', 5);
    e.setSwing(6);
    e.persistNow();
    const f = boot();
    expect(f.getSnapshot().phys).toMatchObject({ gain: 60, fanSpeed: 5, mixing: 0.03 });
    expect(f.getSnapshot().swing).toBe(6);
  });

  it('come from the opened project, not from what was on screen', () => {
    const e = boot();
    e.exportCode();
    const code = e.getSnapshot().codeText;
    e.setPhys('gain', 60);
    e.setCodeText(code);
    e.importCode();
    expect(e.getSnapshot().phys.gain).toBe(25);
  });

  it('stay as set when the view or the board size changes', () => {
    const e = boot();
    e.switchMode('section');
    e.switchMode('plan');
    e.setPhys('gain', 60);
    e.setSwing(6);
    e.switchMode('section');
    expect(e.getSnapshot().phys.gain).toBe(60);
    e.switchMode('plan');
    e.setBoard(34, 24);
    expect(e.getSnapshot().phys.gain).toBe(60);
    expect(e.getSnapshot().swing).toBe(6);
  });
});

describe('a running A/B test', () => {
  it('refuses every change to the design and says why', () => {
    const e = boot();
    e.startTest('A');
    const before = JSON.stringify([Array.from(e.sim.cell), e.getSnapshot().wind, e.getSnapshot().phys, e.sim.cellSize, e.sim.W, e.sim.mode]);
    e.setTool('wall');
    press(e, 2, 2);
    e.setTool('door');
    press(e, 2, 2);
    e.clear();
    e.setWind(9, 0);
    e.setPhys('gain', 70);
    e.setSwing(12);
    e.setCellSize(0.5);
    e.setBoard(40, 30);
    e.switchMode('section');
    e.loadPreset('tube');
    const t = e.sim.t;
    e.resetFlow();
    const ui = e.getSnapshot();
    expect(JSON.stringify([Array.from(e.sim.cell), ui.wind, ui.phys, e.sim.cellSize, e.sim.W, e.sim.mode])).toBe(before);
    expect(ui.swing).toBe(0);
    expect(e.sim.t).toBe(t);
    expect(ui.test).not.toBeNull();
    expect(ui.toast).toBe((e as any).t('test.locked'));
    e.cancelTest();
    e.setWind(9, 0);
    expect(e.getSnapshot().wind.speed).toBe(9);
  });
});

describe('sweep results', () => {
  it('are dropped when the cell size, a physics setting or the fan swing changes', () => {
    const e = boot(),
      a = e as any,
      done = { rows: [], speed: 3, seconds: 60 };
    for (const change of [() => e.setCellSize(0.5), () => e.setPhys('gain', 60), () => e.setSwing(6)]) {
      a.sweepResult = done;
      change();
      expect(e.getSnapshot().sweepResult).toBeNull();
    }
  });
});
