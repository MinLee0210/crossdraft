/* Crossdraft solver: 2D incompressible "stable fluids" on a padded grid.
   Units: velocity m/s, time s, length m (cellSize m per cell).
   Padded index: (x+1) + (y+1)*S, ghost ring at 0 and W+1 / H+1. */

export const T_EMPTY = 0,
  T_WALL = 1,
  T_OPEN = 2,
  T_FAN = 3,
  T_HEAT = 4,
  T_SCREEN = 5,
  T_DOOR = 6;
/** Loss coefficient of a screen, plant or curtain cell: pressure drop = 0.5 * rho * K * u^2 across one cell. Plausible, not measured. */
export const SCREEN_K = 5;
/** Time constant of the averaged face flows, s. Long enough to smooth eddies shed at the corners. */
export const FLUX_TAU = 20;
const R2 = Math.SQRT1_2;
// 8 fan directions: E, SE, S, SW, W, NW, N, NE (screen coords, y down)
export const FAN_VEC: [number, number][] = [
  [1, 0],
  [R2, R2],
  [0, 1],
  [-R2, R2],
  [-1, 0],
  [-R2, -R2],
  [0, -1],
  [R2, -R2]
];
export const FAN_STEP: [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1]
];

/**
 * The cells a fan drives: the fan cell and its neighbours across the jet. Neighbours of an in-grid fan are at most one cell
 * away in x and y, so they land in the same row or the ghost ring and never wrap to the other side of the grid.
 * For the four diagonal directions the three cells only touch at corners, which the pressure projection treats as a gap
 * and mostly cancels, so two bridge cells (on the upstream side) make the line 4-connected.
 */
export function fanJetCells(c: number, dir: number, S: number, N: number): number[] {
  const px = -FAN_STEP[dir][1],
    py = FAN_STEP[dir][0],
    out: number[] = [];
  for (let k = -1; k <= 1; k++) out.push(c + k * px + k * py * S);
  if (px !== 0 && py !== 0) {
    // Bridge on the upstream side of the fan, so the jet is not pinched by cells it has already pushed past.
    const fx = FAN_STEP[dir][0];
    for (const [qx, qy] of [
      [px, py],
      [-px, -py]
    ])
      out.push(qx * fx < 0 ? c + qx : c + qy * S);
  }
  return out.filter((x) => x > S && x < N - S);
}

export type Mode = 'plan' | 'section';

export interface Room {
  id: number;
  name: string;
  cells: number;
  cx: number;
  cy: number;
}
export interface RoomStat {
  id: number;
  name: string;
  cells: number;
  area: number;
  cx: number;
  cy: number;
  speed: number;
  dead: number;
  fresh: number;
  age: number;
  temp: number;
  t50: number | null;
  t90: number | null;
}
export interface Score {
  score: number;
  flush: number;
  dead: number;
  comfort: number;
  speed: number;
  age: number;
  worstT90: number | null;
  area: number;
}

// Bilinear sample that ignores solid cells (weights renormalised).
function bil(q: Float32Array, x: number, y: number, W: number, H: number, S: number, solid: Uint8Array, fb: number): number {
  if (x < 0.5) x = 0.5;
  else if (x > W + 0.5) x = W + 0.5;
  if (y < 0.5) y = 0.5;
  else if (y > H + 0.5) y = H + 0.5;
  const i0 = x | 0,
    j0 = y | 0,
    s1 = x - i0,
    t1 = y - j0,
    s0 = 1 - s1,
    t0 = 1 - t1;
  const a = i0 + j0 * S,
    b = a + 1,
    c = a + S,
    d = c + 1;
  let w0 = s0 * t0,
    w1 = s1 * t0,
    w2 = s0 * t1,
    w3 = s1 * t1;
  if (solid[a]) w0 = 0;
  if (solid[b]) w1 = 0;
  if (solid[c]) w2 = 0;
  if (solid[d]) w3 = 0;
  const sw = w0 + w1 + w2 + w3;
  if (sw < 1e-5) return fb;
  return (w0 * q[a] + w1 * q[b] + w2 * q[c] + w3 * q[d]) / sw;
}

/** Two scores this close are a tie: refining the grid of the same drawing moves the gap between two layouts by about this much. */
export const SCORE_NOISE = 5;

export class Sim {
  mode: Mode = 'plan'; // 'plan' (top-down, no gravity) | 'section' (side view, buoyancy on)
  cellSize = 0.25; // metres per cell
  speed = 3;
  deg = 270;
  wx = 3;
  wy = 0; // wind: m/s, "from" bearing in degrees
  mixing = 0.03; // eddy diffusivity, m^2/s
  swirl = 0.5; // vorticity confinement strength
  heatDT = 15; // heater excess temperature, K
  fanSpeed = 3; // m/s at fan face
  iters = 16;
  omega = 1.8; // pressure iterations, SOR factor (1.95 diverges)
  cool = 0.03; // section: heat loss rate of the plume, 1/s
  coolPlan = 0.0015; // plan: slow envelope loss, 1/s
  gain = 25; // plan: internal heat gain, W per m2 of floor
  ceilH = 2.7; // ceiling height in m, converts W/m2 into K/s

  /** Tunable fields a resized or rebuilt Sim inherits from the old one. Add a new tunable here, next to its declaration. */
  static readonly PARAMS = [
    'mode',
    'cellSize',
    'speed',
    'deg',
    'mixing',
    'swirl',
    'heatDT',
    'fanSpeed',
    'iters',
    'omega',
    'cool',
    'coolPlan',
    'gain',
    'ceilH',
    'swing'
  ] as const;
  copyParamsFrom(old: Sim): void {
    const self = this as unknown as Record<string, unknown>,
      src = old as unknown as Record<string, unknown>;
    for (const k of Sim.PARAMS) self[k] = src[k];
  }

  W = 0;
  H = 0;
  S = 0;
  N = 0;
  u!: Float32Array;
  v!: Float32Array;
  u0!: Float32Array;
  v0!: Float32Array;
  p!: Float32Array;
  div!: Float32Array;
  om!: Float32Array;
  aw!: Float32Array;
  fresh!: Float32Array;
  fresh0!: Float32Array;
  age!: Float32Array;
  age0!: Float32Array;
  temp!: Float32Array;
  temp0!: Float32Array;
  spd!: Float32Array;
  /** Flow across the right and the bottom face of each cell, m/s. Unlike u and v these balance in every cell, so volumes are measured from them. */
  fu!: Float32Array;
  fv!: Float32Array;
  /** The same, averaged over the last FLUX_TAU seconds since the drawing or wind last changed. */
  mfu!: Float32Array;
  mfv!: Float32Array;
  private fluxT = 0;
  cell!: Uint8Array;
  fdir!: Uint8Array;
  solid!: Uint8Array;
  pNeu!: Uint8Array;
  labels!: Int16Array;
  rooms: Room[] = [];
  fans: number[] = [];
  heaters: number[] = [];
  screens: number[] = [];
  swing = 0; // fan oscillation period in s, 0 = fixed
  sideKind: number[] = [0, 0, 0, 0]; // L,R,T,B : 0 outflow, 1 inflow, 2 wall
  t = 0;
  maxV = 0;
  track: Record<number, { t50: number | null; t90: number | null }> = {};
  trackAcc = 0;
  dirty = false;
  private _sv: [number, number] = [0, 0];
  private queue!: Int32Array;
  ex = 3;
  ey = 0;

  /** Direction of a fan right now: its set direction, nudged one 45 degree step each way when oscillating. */
  fanDirNow(c: number): number {
    const d = this.fdir[c];
    if (this.swing <= 0) return d;
    return (d + Math.round(Math.sin((2 * Math.PI * this.t) / this.swing) * 1.4) + 8) & 7;
  }

  constructor(W: number, H: number) {
    this.alloc(W, H);
  }

  alloc(W: number, H: number): void {
    this.W = W;
    this.H = H;
    this.S = W + 2;
    const N = (this.N = (W + 2) * (H + 2));
    const F = () => new Float32Array(N);
    this.u = F();
    this.v = F();
    this.u0 = F();
    this.v0 = F();
    this.p = F();
    this.div = F();
    this.om = F();
    this.aw = F();
    this.fresh = F();
    this.fresh0 = F();
    this.age = F();
    this.age0 = F();
    this.temp = F();
    this.temp0 = F();
    this.spd = F();
    this.fu = F();
    this.fv = F();
    this.mfu = F();
    this.mfv = F();
    this.fluxT = 0;
    this.cell = new Uint8Array(N);
    this.fdir = new Uint8Array(N);
    this.solid = new Uint8Array(N);
    this.pNeu = new Uint8Array(N);
    this.labels = new Int16Array(N);
    this.rooms = [];
    this.fans = [];
    this.heaters = [];
    this.screens = [];
    this.sideKind = [0, 0, 0, 0];
    this.t = 0;
    this.maxV = 0;
    this.track = {};
    this.trackAcc = 0;
    this.dirty = false;
    this.queue = new Int32Array(W * H);
    this.ex = this.wx;
    this.ey = this.wy;
  }

  idx(x: number, y: number): number {
    return x + 1 + (y + 1) * this.S;
  }

  setWind(speed: number, deg: number): void {
    this.speed = speed;
    this.deg = deg;
    const r = (deg * Math.PI) / 180;
    // "deg" is where the wind comes FROM (0 = N, 90 = E); screen y points down.
    this.wx = -speed * Math.sin(r);
    this.wy = speed * Math.cos(r);
    this.rebuild();
  }

  /* Recompute masks, boundary kinds and room labels after any layout/wind/mode change. */
  rebuild(): void {
    const W = this.W,
      H = this.H,
      S = this.S,
      cell = this.cell,
      solid = this.solid,
      pNeu = this.pNeu;
    solid.fill(0);
    pNeu.fill(0);
    this.fans.length = 0;
    this.heaters.length = 0;
    this.screens.length = 0;
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        const t = cell[c];
        if (t === T_WALL || t === T_DOOR) {
          solid[c] = 1;
          pNeu[c] = 1;
          this.u[c] = 0;
          this.v[c] = 0;
        } else if (t === T_FAN) this.fans.push(c);
        else if (t === T_HEAT) this.heaters.push(c);
        else if (t === T_SCREEN) this.screens.push(c);
      }
    }
    const sec = this.mode === 'section';
    this.ex = this.wx;
    this.ey = sec ? 0 : this.wy;
    const eps = 1e-3,
      k = this.sideKind;
    k[0] = this.ex > eps ? 1 : 0;
    k[1] = this.ex < -eps ? 1 : 0;
    k[2] = this.ey > eps ? 1 : 0;
    k[3] = this.ey < -eps ? 1 : 0;
    if (sec) {
      k[2] = 2;
      k[3] = 2;
    } // free-slip lid above, closed ground below; west/east stay open
    const mark = (c: number, kind: number) => {
      if (kind === 1) pNeu[c] = 1;
      else if (kind === 2) {
        pNeu[c] = 1;
        solid[c] = 1;
      }
    };
    for (let j = 1; j <= H; j++) {
      mark(j * S, k[0]);
      mark(j * S + W + 1, k[1]);
    }
    for (let i = 1; i <= W; i++) {
      mark(i, k[2]);
      mark(i + (H + 1) * S, k[3]);
    }
    const cm = (c: number, a: number, b: number) => {
      pNeu[c] = 1;
      if (a === 2 || b === 2) solid[c] = 1;
    };
    cm(0, k[0], k[2]);
    cm(W + 1, k[1], k[2]);
    cm((H + 1) * S, k[0], k[3]);
    cm((H + 1) * S + W + 1, k[1], k[3]);
    this.analyze();
    this.track = {};
    this.trackAcc = 0;
    this.fluxT = 0;
  }

  /* Label connected free regions. Walls and openings separate regions.
     label -1 = outside (touches domain edge), k>=1 = room k, -3 = tiny pocket. */
  analyze(): void {
    const W = this.W,
      H = this.H,
      S = this.S,
      cell = this.cell,
      lab = this.labels,
      q = this.queue;
    lab.fill(0);
    for (let i = 0; i <= W + 1; i++) {
      lab[i] = -9;
      lab[i + (H + 1) * S] = -9;
    } // ghost ring: visited, marks the border
    for (let j = 0; j <= H + 1; j++) {
      lab[j * S] = -9;
      lab[j * S + W + 1] = -9;
    }
    const rooms: Room[] = [];
    let next = 1;
    const offs = [-1, 1, -S, S];
    for (let j = 1; j <= H; j++) {
      for (let i = 1; i <= W; i++) {
        const c = i + j * S,
          t = cell[c];
        if (lab[c] !== 0 || t === T_WALL || t === T_DOOR || t === T_OPEN) continue;
        let head = 0,
          tail = 0,
          border = false,
          sx = 0,
          sy = 0;
        q[tail++] = c;
        lab[c] = -2;
        while (head < tail) {
          const m = q[head++];
          sx += m % S;
          sy += (m / S) | 0;
          for (const o of offs) {
            const z = m + o;
            if (lab[z] === -9) border = true;
            else if (lab[z] === 0 && cell[z] !== T_WALL && cell[z] !== T_DOOR && cell[z] !== T_OPEN) {
              lab[z] = -2;
              q[tail++] = z;
            }
          }
        }
        let L: number;
        if (border) L = -1;
        else if (tail < 4) L = -3;
        else {
          L = next++;
          rooms.push({ id: L, name: 'R' + L, cells: tail, cx: sx / tail - 1, cy: sy / tail - 1 });
        }
        for (let n = 0; n < tail; n++) lab[q[n]] = L;
      }
    }
    this.rooms = rooms;
  }

  /* Reset all fields. Outside air starts fresh and moving, inside air starts stale and still. */
  resetFlow(): void {
    const W = this.W,
      H = this.H,
      S = this.S;
    for (const a of [
      this.u,
      this.v,
      this.u0,
      this.v0,
      this.p,
      this.div,
      this.om,
      this.aw,
      this.fresh,
      this.fresh0,
      this.age,
      this.age0,
      this.temp,
      this.temp0,
      this.spd,
      this.fu,
      this.fv,
      this.mfu,
      this.mfv
    ])
      a.fill(0);
    this.fluxT = 0;
    this.analyze();
    const lab = this.labels,
      f = this.fresh,
      cell = this.cell;
    for (let j = 1; j <= H; j++) {
      for (let i = 1; i <= W; i++) {
        const c = i + j * S;
        if (lab[c] === -1) {
          f[c] = 1;
          this.u[c] = this.ex;
          this.v[c] = this.ey;
        } else if (cell[c] === T_OPEN) f[c] = 0.5;
      }
    }
    this.setGhost(f, 1);
    this.t = 0;
    this.track = {};
    this.trackAcc = 0;
    this.dirty = false;
    this.maxV = 0;
    this.applyVelBC(this.u, this.v);
  }

  suggestDt(): number {
    // CFL guide. Corner cells can spike far above the free stream, so the estimate is clamped to a band around it.
    let base = Math.max(Math.hypot(this.ex, this.ey), 1);
    if (this.fans.length) base = Math.max(base, this.fanSpeed);
    const vmax = Math.min(Math.max(this.maxV, base), 2.5 * base);
    return Math.min(0.1, Math.max(0.01, (0.8 * this.cellSize) / vmax));
  }

  applyVelBC(u: Float32Array, v: Float32Array): void {
    const W = this.W,
      H = this.H,
      S = this.S,
      k = this.sideKind,
      ex = this.ex,
      ey = this.ey;
    for (let j = 1; j <= H; j++) {
      const a = j * S,
        b = a + W + 1;
      if (k[0] === 1) {
        u[a] = ex;
        v[a] = ey;
      } else if (k[0] === 2) {
        u[a] = -u[a + 1];
        v[a] = v[a + 1];
      } else {
        u[a] = u[a + 1];
        v[a] = v[a + 1];
      }
      if (k[1] === 1) {
        u[b] = ex;
        v[b] = ey;
      } else if (k[1] === 2) {
        u[b] = -u[b - 1];
        v[b] = v[b - 1];
      } else {
        u[b] = u[b - 1];
        v[b] = v[b - 1];
      }
    }
    for (let i = 1; i <= W; i++) {
      const a = i,
        b = i + (H + 1) * S;
      if (k[2] === 1) {
        u[a] = ex;
        v[a] = ey;
      } else if (k[2] === 2) {
        u[a] = u[a + S];
        v[a] = -v[a + S];
      } else {
        u[a] = u[a + S];
        v[a] = v[a + S];
      }
      if (k[3] === 1) {
        u[b] = ex;
        v[b] = ey;
      } else if (k[3] === 2) {
        u[b] = u[b - S];
        v[b] = -v[b - S];
      } else {
        u[b] = u[b - S];
        v[b] = v[b - S];
      }
    }
    const cr = (c: number, a: number, b: number) => {
      u[c] = 0.5 * (u[a] + u[b]);
      v[c] = 0.5 * (v[a] + v[b]);
    };
    cr(0, 1, S);
    cr(W + 1, W, W + 1 + S);
    cr((H + 1) * S, (H + 1) * S + 1, H * S);
    cr((H + 1) * S + W + 1, (H + 1) * S + W, H * S + W + 1);
  }

  setGhost(q: Float32Array, val: number): void {
    const W = this.W,
      H = this.H,
      S = this.S,
      k = this.sideKind;
    if (k[0] !== 2) for (let j = 0; j <= H + 1; j++) q[j * S] = val;
    if (k[1] !== 2) for (let j = 0; j <= H + 1; j++) q[W + 1 + j * S] = val;
    if (k[2] !== 2) for (let i = 0; i <= W + 1; i++) q[i] = val;
    if (k[3] !== 2) for (let i = 0; i <= W + 1; i++) q[i + (H + 1) * S] = val;
  }

  /* Semi-Lagrangian advection of a scalar by (u,v). Ghost cells hold ambient air. */
  private advS(q: Float32Array, q0: Float32Array, dtc: number, ambient: number): void {
    const W = this.W,
      H = this.H,
      S = this.S,
      u = this.u,
      v = this.v,
      solid = this.solid;
    q0.set(q);
    this.setGhost(q0, ambient);
    this.setGhost(q, ambient);
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        if (solid[c]) continue;
        q[c] = bil(q0, i - dtc * u[c], j - dtc * v[c], W, H, S, solid, q0[c]);
      }
    }
  }

  /* Explicit eddy diffusion, conservative, no flux through walls. */
  private diffuse(q: Float32Array, q0: Float32Array, kk: number): void {
    if (kk <= 0) return;
    const W = this.W,
      H = this.H,
      S = this.S,
      solid = this.solid;
    q0.set(q);
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        if (solid[c]) continue;
        const qc = q0[c];
        let s = 0;
        if (!solid[c - 1]) s += q0[c - 1] - qc;
        if (!solid[c + 1]) s += q0[c + 1] - qc;
        if (!solid[c - S]) s += q0[c - S] - qc;
        if (!solid[c + S]) s += q0[c + S] - qc;
        q[c] = qc + kk * s;
      }
    }
  }

  private project(): void {
    const W = this.W,
      H = this.H,
      S = this.S,
      u = this.u,
      v = this.v,
      p = this.p,
      div = this.div,
      pNeu = this.pNeu,
      solid = this.solid,
      fu = this.fu,
      fv = this.fv;
    this.applyVelBC(u, v);
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        if (pNeu[c]) {
          div[c] = 0;
          p[c] = 0;
          fu[c] = 0;
          fv[c] = 0;
          continue;
        }
        // Net flow out of the cell through its four faces. A wall face passes nothing.
        const uc = u[c],
          vc = v[c];
        const r = solid[c + 1] ? 0 : pNeu[c + 1] ? u[c + 1] : 0.5 * (uc + u[c + 1]),
          l = solid[c - 1] ? 0 : pNeu[c - 1] ? u[c - 1] : 0.5 * (uc + u[c - 1]),
          b = solid[c + S] ? 0 : pNeu[c + S] ? v[c + S] : 0.5 * (vc + v[c + S]),
          t = solid[c - S] ? 0 : pNeu[c - S] ? v[c - S] : 0.5 * (vc + v[c - S]);
        div[c] = l - r + t - b;
        // Flow across the right and bottom faces, before the pressure correction below.
        fu[c] = r;
        fv[c] = b;
      }
    }
    const om = this.omega,
      it = this.iters;
    for (let k = 0; k < it; k++) {
      for (let j = 1; j <= H; j++) {
        let c = j * S + 1;
        for (let i = 1; i <= W; i++, c++) {
          if (pNeu[c]) continue;
          let n = 0,
            s = 0;
          if (!pNeu[c - 1]) {
            n++;
            s += p[c - 1];
          }
          if (!pNeu[c + 1]) {
            n++;
            s += p[c + 1];
          }
          if (!pNeu[c - S]) {
            n++;
            s += p[c - S];
          }
          if (!pNeu[c + S]) {
            n++;
            s += p[c + S];
          }
          if (n === 0) continue;
          p[c] += om * ((s + div[c]) / n - p[c]);
        }
      }
    }
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        if (pNeu[c]) {
          u[c] = 0;
          v[c] = 0;
          continue;
        }
        const pc = p[c];
        const pl = pNeu[c - 1] ? pc : p[c - 1],
          pr = pNeu[c + 1] ? pc : p[c + 1];
        const pt = pNeu[c - S] ? pc : p[c - S],
          pb = pNeu[c + S] ? pc : p[c + S];
        u[c] -= 0.5 * (pr - pl);
        v[c] -= 0.5 * (pb - pt);
        fu[c] -= pr - pc;
        fv[c] -= pb - pc;
      }
    }
  }

  /** Running mean of the face flows: a plain mean at first, then an exponential one. Averaging balanced flows keeps them balanced. */
  private averageFlux(dt: number): void {
    this.fluxT += dt;
    const a = dt / Math.min(this.fluxT, FLUX_TAU),
      { fu, fv, mfu, mfv, N } = this;
    for (let c = 0; c < N; c++) {
      mfu[c] += a * (fu[c] - mfu[c]);
      mfv[c] += a * (fv[c] - mfv[c]);
    }
  }

  step(dt: number): void {
    const W = this.W,
      H = this.H,
      S = this.S,
      h = this.cellSize,
      dtc = dt / h;
    const u = this.u,
      v = this.v,
      u0 = this.u0,
      v0 = this.v0,
      solid = this.solid,
      temp = this.temp;
    const sec = this.mode === 'section';
    this.applyVelBC(u, v);

    // 1. body forces ------------------------------------------------------
    if (sec) {
      // Boussinesq buoyancy: warm air rises (screen y is down)
      const kb = (dt * 9.81) / 293;
      for (let j = 1; j <= H; j++) {
        let c = j * S + 1;
        for (let i = 1; i <= W; i++, c++) if (!solid[c]) v[c] -= kb * temp[c];
      }
    }
    for (const c of this.fans) {
      // fans: 3-cell wide jet
      const d = this.fanDirNow(c),
        fx = FAN_VEC[d][0] * this.fanSpeed,
        fy = FAN_VEC[d][1] * this.fanSpeed;
      for (const x of fanJetCells(c, d, S, this.N))
        if (!solid[x]) {
          u[x] = fx;
          v[x] = fy;
        }
    }
    for (const c of this.screens) {
      // porous obstacles: quadratic drag, applied implicitly so it stays stable
      const f = 1 / (1 + (dt * SCREEN_K * Math.hypot(u[c], v[c])) / (2 * h));
      u[c] *= f;
      v[c] *= f;
    }
    if (this.swirl > 0) {
      // vorticity confinement keeps eddies alive
      const om = this.om,
        aw = this.aw,
        eps = this.swirl * h;
      om.fill(0);
      aw.fill(0);
      for (let j = 2; j < H; j++) {
        let c = j * S + 2;
        for (let i = 2; i < W; i++, c++) {
          if (solid[c] || solid[c - 1] || solid[c + 1] || solid[c - S] || solid[c + S]) continue;
          const w = (0.5 * (v[c + 1] - v[c - 1] - (u[c + S] - u[c - S]))) / h;
          om[c] = w;
          aw[c] = Math.abs(w);
        }
      }
      for (let j = 3; j < H - 1; j++) {
        let c = j * S + 3;
        for (let i = 3; i < W - 1; i++, c++) {
          if (om[c] === 0) continue;
          let nx = 0.5 * (aw[c + 1] - aw[c - 1]),
            ny = 0.5 * (aw[c + S] - aw[c - S]);
          const l = Math.sqrt(nx * nx + ny * ny) + 1e-9;
          nx /= l;
          ny /= l;
          u[c] += dt * eps * ny * om[c];
          v[c] -= dt * eps * nx * om[c];
        }
      }
    }
    for (const c of this.heaters) temp[c] = this.heatDT;

    // 2. advect velocity -------------------------------------------------
    u0.set(u);
    v0.set(v);
    this.applyVelBC(u0, v0);
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        if (solid[c]) continue;
        const x = i - dtc * u0[c],
          y = j - dtc * v0[c];
        u[c] = bil(u0, x, y, W, H, S, solid, u0[c]);
        v[c] = bil(v0, x, y, W, H, S, solid, v0[c]);
      }
    }

    // 3. project to divergence-free ---------------------------------------
    this.project();
    this.averageFlux(dt);

    // 4. scalars: fresh air, air age, temperature ------------------------
    const kk = Math.min(0.2, (this.mixing * dt) / (h * h));
    this.advS(this.fresh, this.fresh0, dtc, 1);
    this.diffuse(this.fresh, this.fresh0, kk);
    this.advS(this.age, this.age0, dtc, 0);
    this.diffuse(this.age, this.age0, kk);
    this.advS(temp, this.temp0, dtc, 0);
    this.diffuse(temp, this.temp0, kk);
    const decay = Math.exp(-(sec ? this.cool : this.coolPlan) * dt),
      age = this.age,
      fresh = this.fresh,
      lab = this.labels;
    const gainRate = sec ? 0 : this.gain / (1200 * this.ceilH); // K/s: W/m2 over (rho*cp = 1200 J/m3K) x ceiling height
    let mx = 0;
    const a = 1 - Math.exp(-dt / 3),
      spd = this.spd;
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        if (solid[c]) continue;
        age[c] += dt;
        temp[c] *= decay;
        if (gainRate > 0 && lab[c] > 0) temp[c] += gainRate * dt; // heat load inside rooms only
        if (fresh[c] < 0) fresh[c] = 0;
        else if (fresh[c] > 1) fresh[c] = 1;
        const uu = u[c],
          vv = v[c];
        let s = Math.sqrt(uu * uu + vv * vv);
        if (s > 30) {
          const f = 30 / s;
          u[c] = uu * f;
          v[c] = vv * f;
          s = 30;
        }
        spd[c] += (s - spd[c]) * a;
        if (s > mx) mx = s;
      }
    }
    for (const c of this.heaters) temp[c] = this.heatDT;
    this.maxV = mx;
    this.t += dt;
    this.trackAcc += dt;
    if (this.trackAcc >= 0.5) {
      this.trackAcc = 0;
      this.updateTrack();
    }
  }

  updateTrack(): void {
    const st = this.roomStats(0.1);
    for (const r of st) {
      const tr = this.track[r.id] || (this.track[r.id] = { t50: null, t90: null });
      if (tr.t50 === null && r.fresh >= 0.5) tr.t50 = this.t;
      if (tr.t90 === null && r.fresh >= 0.9) tr.t90 = this.t;
    }
  }

  /* Per-room statistics. deadThr is the still-air speed threshold in m/s. */
  roomStats(deadThr: number): RoomStat[] {
    const W = this.W,
      H = this.H,
      S = this.S,
      lab = this.labels,
      spd = this.spd;
    const R = this.rooms,
      n = R.length;
    const acc = R.map(() => ({ sv: 0, dead: 0, fr: 0, ag: 0, tp: 0 }));
    for (let j = 1; j <= H; j++) {
      let c = j * S + 1;
      for (let i = 1; i <= W; i++, c++) {
        const L = lab[c];
        if (L < 1) continue;
        const a = acc[L - 1];
        a.sv += spd[c];
        a.fr += this.fresh[c];
        a.ag += this.age[c];
        a.tp += this.temp[c];
        if (spd[c] < deadThr) a.dead++;
      }
    }
    const h2 = this.cellSize * this.cellSize,
      out: RoomStat[] = [];
    for (let k = 0; k < n; k++) {
      const r = R[k],
        a = acc[k],
        c = r.cells,
        tr = this.track[r.id] || { t50: null, t90: null };
      out.push({
        id: r.id,
        name: r.name,
        cells: c,
        area: c * h2,
        cx: r.cx,
        cy: r.cy,
        speed: a.sv / c,
        dead: a.dead / c,
        fresh: a.fr / c,
        age: a.ag / c,
        temp: a.tp / c,
        t50: tr.t50,
        t90: tr.t90
      });
    }
    return out;
  }

  sampleVel(x: number, y: number): [number, number] {
    const sv = this._sv;
    sv[0] = bil(this.u, x, y, this.W, this.H, this.S, this.solid, 0);
    sv[1] = bil(this.v, x, y, this.W, this.H, this.S, this.solid, 0);
    return sv;
  }

  static score(stats: RoomStat[] | null | undefined): Score | null {
    if (!stats || !stats.length) return null;
    let A = 0,
      fr = 0,
      dd = 0,
      cm = 0,
      sp = 0,
      ag = 0,
      worst = 0,
      unk = false;
    for (const r of stats) {
      A += r.area;
      fr += r.area * r.fresh;
      dd += r.area * r.dead;
      sp += r.area * r.speed;
      ag += r.area * r.age;
      const v = r.speed,
        c = (1 - r.dead) * (v <= 0.3 ? 1 : Math.max(0, Math.min(1, (1.5 - v) / 1.2))); // still air is stuffy, not comfortable
      cm += r.area * c;
      if (r.t90 === null) unk = true;
      else if (r.t90 > worst) worst = r.t90;
    }
    const flush = fr / A,
      dead = dd / A,
      comfort = cm / A;
    return {
      score: Math.round(50 * flush + 30 * (1 - dead) + 20 * comfort),
      flush,
      dead,
      comfort,
      speed: sp / A,
      age: ag / A,
      worstT90: unk ? null : worst,
      area: A
    };
  }
}
