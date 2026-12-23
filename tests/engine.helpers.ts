// The engine with the DOM stubbed out: no canvas is drawn, but every code path runs. Importing this file installs the stubs around each test.
import { afterEach, beforeEach, vi } from 'vitest';
import { Engine } from '../lib/engine';

function makeCtx(): any {
  const ctx: any = new Proxy(
    {},
    {
      get: (_t, k) => {
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
        if (k === 'createPattern') return () => ({});
        return () => ctx;
      },
      set: () => true
    }
  );
  return ctx;
}
export function makeCanvas(cssW = 1200, cssH = 800): any {
  const ctx = makeCtx();
  return {
    width: 0,
    height: 0,
    style: {},
    clientWidth: cssW,
    clientHeight: cssH,
    getContext: () => ctx,
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: cssW, height: cssH })
  };
}
export const ev = (x: number, y: number, extra: object = {}): any => ({
  clientX: x,
  clientY: y,
  button: 0,
  pointerType: 'mouse',
  pointerId: 1,
  shiftKey: false,
  preventDefault() {},
  ...extra
});

export let store: Record<string, string>;
beforeEach(() => {
  store = {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    }
  });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('document', {
    createElement: () => makeCanvas(),
    documentElement: { getAttribute: () => 'light' },
    activeElement: null,
    body: { appendChild() {} }
  });
  vi.stubGlobal('window', {
    devicePixelRatio: 1,
    innerHeight: 800,
    innerWidth: 1200,
    location: { hash: '', origin: 'http://x', pathname: '/' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    history: { replaceState() {} }
  });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#336699' }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    'Path2D',
    class {
      rect() {}
    }
  );
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
const engines: Engine[] = [];
afterEach(() => {
  engines.splice(0).forEach((e) => e.detach());
  vi.unstubAllGlobals();
});

export function boot(): Engine {
  const e = new Engine(),
    cv = makeCanvas(),
    wrap = { clientWidth: 1200, clientHeight: 800 };
  e.attach(cv, wrap as any, makeCanvas());
  engines.push(e);
  return e;
}
export const frames = (e: Engine, n: number) => {
  for (let i = 0; i < n; i++) (e as any).frame(i * 16);
  if ((e as any).failed) throw new Error('frame loop failed');
};
/** Canvas pixel of a world point in metres. */
export const px = (e: Engine, mx: number, my: number): [number, number] => {
  const a = e as any;
  return [(a.offX + mx * a.pm) / a.DPR, (a.offY + my * a.pm) / a.DPR];
};
export const walls = (e: Engine, b = 0): number => {
  const s = (e as any).boards[b] === (e as any).cur ? e.sim : (e as any).boards[b].sim;
  let n = 0;
  for (let i = 0; i < s.cell.length; i++) if (s.cell[i] === 1) n++;
  return n;
};
