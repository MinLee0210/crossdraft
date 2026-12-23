/* Flow through openings and air changes per hour, read from the solver's velocity field. Pure, indicative. */
import { findOpenings } from './openings';
import type { Sim } from './sim';

/** Air flow through one opening that joins a room and the outside. Flow is per metre of depth (m²/s): the plan has no height. */
export interface OpeningFlow {
  room: number;
  /** Compass side the opening faces (0 = N, 90 = E). */
  facing: number;
  /** Width of the opening in metres. */
  width: number;
  /** Air entering the room, m²/s. */
  inflow: number;
  /** Air leaving the room, m²/s. */
  outflow: number;
}
export interface RoomFlow {
  id: number;
  /** Air changes per hour: the inflow through the room's outside openings, per hour, divided by the room's area. */
  ach: number;
}
/** Above this share of the board's width the sides of the board squeeze the wind, and flows through the house read clearly high. */
export const BLOCKAGE_MAX = 1 / 3;

/** Share of the board's width, seen along the wind, that the drawing covers. 0 when nothing is drawn or there is no wind. Plan view only. */
export function blockage(sim: Sim): number {
  const L = Math.hypot(sim.ex, sim.ey);
  if (sim.mode !== 'plan' || L < 0.05) return 0;
  const { W, H, S, labels: lab, solid } = sim,
    nx = Math.abs(sim.ey) / L,
    ny = Math.abs(sim.ex) / L,
    sx = -sim.ey / L,
    sy = sim.ex / L;
  let lo = Infinity,
    hi = -Infinity;
  for (let j = 1; j <= H; j++)
    for (let i = 1; i <= W; i++) {
      const c = i + j * S;
      if (lab[c] <= 0 && !solid[c]) continue;
      const d = i * sx + j * sy;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
  return hi < lo ? 0 : (hi - lo + nx + ny) / (W * nx + H * ny);
}

export interface FlowResult {
  openings: OpeningFlow[];
  rooms: RoomFlow[];
}

/**
 * Looks only at openings that touch exactly one room and the outside (windows, front doors). The flow is read on the faces between
 * the opening's cells and the room's cells, from the solver's averaged face flows, which balance cell by cell: over a settled run
 * a room takes in as much air as it gives out. Dividing by the room's area makes the ceiling height cancel out, which assumes the
 * opening spans the full height, so a real window passes less. Plan view only.
 */
export function flowThrough(sim: Sim, areas: { id: number; area: number }[]): FlowResult {
  const out: FlowResult = { openings: [], rooms: [] };
  if (sim.mode !== 'plan') return out;
  const { S, cellSize: h, labels: lab, mfu, mfv } = sim;
  for (const o of findOpenings(sim)) {
    if (!o.outside || o.rooms.length !== 1 || o.facing === null) continue;
    const room = o.rooms[0];
    let inflow = 0,
      outflow = 0;
    const face = (q: number) => {
      if (q > 0) inflow += q * h;
      else outflow -= q * h;
    };
    for (const c of o.cells) {
      if (lab[c + 1] === room) face(mfu[c]);
      if (lab[c - 1] === room) face(-mfu[c - 1]);
      if (lab[c + S] === room) face(mfv[c]);
      if (lab[c - S] === room) face(-mfv[c - S]);
    }
    out.openings.push({ room, facing: o.facing, width: o.width * h, inflow, outflow });
  }
  for (const r of areas) {
    const q = out.openings.filter((o) => o.room === r.id).reduce((a, o) => a + o.inflow, 0);
    if (r.area > 0 && out.openings.some((o) => o.room === r.id)) out.rooms.push({ id: r.id, ach: (3600 * q) / r.area });
  }
  return out;
}
