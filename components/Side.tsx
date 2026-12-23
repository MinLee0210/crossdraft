'use client';

import { useEffect, useRef, useState } from 'react';
import type { Engine, TestResult, UiState } from '@/lib/engine';
import { FS_SOURCES } from '@/lib/fengshui';
import { BLOCKAGE_MAX } from '@/lib/flow';
import { beaufort, compass, fmt, pct } from '@/lib/format';
import { GRID_MAX, GRID_MIN } from '@/lib/layout';
import { MAX_BOARDS } from '@/lib/project';
import { PRESETS } from '@/lib/presets';
import { WIND_PRESETS } from '@/lib/winds';
import { SCORE_NOISE } from '@/lib/sim';
import { summarise } from '@/lib/sweep';
import { useLang, useT } from './I18n';
import { WindRose } from './WindRose';

interface Props {
  engine: Engine;
  ui: UiState;
}

/* ------------------------------------------------------------------ wind */
function Dial({ engine, ui }: Props) {
  const t = useT(),
    lang = useLang();
  const svg = useRef<SVGSVGElement>(null);
  const down = useRef(false);
  const { speed, deg, ex, ey } = ui.wind;
  const set = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect(),
      dx = e.clientX - (r.left + r.width / 2),
      dy = e.clientY - (r.top + r.height / 2),
      L = Math.hypot(dx, dy);
    if (L < 6) return;
    let d = (Math.atan2(-dx / L, dy / L) * 180) / Math.PI;
    d = ((d % 360) + 360) % 360;
    if (!e.shiftKey) d = Math.round(d / 5) * 5;
    engine.setWind(speed, d % 360);
  };
  const r = Math.atan2(ey, ex);
  const ang = Math.abs(ex) + Math.abs(ey) > 1e-6 ? r : Math.atan2(Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180));
  return (
    <svg
      ref={svg}
      id="dial"
      viewBox="0 0 120 120"
      role="img"
      aria-label={t('wind.dial')}
      style={{ cursor: down.current ? 'grabbing' : 'grab' }}
      onPointerDown={(e) => {
        down.current = true;
        try {
          svg.current!.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        set(e);
      }}
      onPointerMove={(e) => {
        if (down.current) set(e);
      }}
      onPointerUp={() => {
        down.current = false;
      }}
      onPointerCancel={() => {
        down.current = false;
      }}
    >
      <circle className="ring" cx="60" cy="60" r="52" />
      <path className="tick" d="M60 8v8M60 104v8M8 60h8M104 60h8" />
      <text x="60" y="26">
        {compass(0, lang, true)}
      </text>
      <text x="96" y="61">
        {compass(90, lang, true)}
      </text>
      <text x="60" y="95">
        {compass(180, lang, true)}
      </text>
      <text x="24" y="61">
        {compass(270, lang, true)}
      </text>
      <g transform={`rotate(${(ang * 180) / Math.PI} 60 60)`} style={{ opacity: speed < 0.05 ? 0.35 : 1 }}>
        <path className="arrow" d="M60 60H92" />
        <path className="head" d="M100 60l-10-6v12z" />
        <circle className="knob" cx="60" cy="60" r="4" />
      </g>
    </svg>
  );
}

function Wind({ engine, ui }: Props) {
  const t = useT(),
    lang = useLang();
  const { speed, deg, ex } = ui.wind,
    sec = ui.mode === 'section';
  const matched = WIND_PRESETS.find((p) => p.speed === speed && p.deg === deg)?.id ?? '';
  return (
    <section className="blk">
      <h2>{t('wind.title')}</h2>
      <div className="windrow">
        <Dial engine={engine} ui={ui} />
        <div className="wctl">
          <div className="big mono">
            {compass(deg, lang)} {Math.round(deg)}&deg;
          </div>
          <div className="muted">{speed < 0.05 ? t('wind.none') : t('wind.blowsTo', { dir: compass(deg + 180, lang) })}</div>
          <div className="muted">{t(beaufort(speed)) + (sec && Math.abs(ex) < 1e-3 ? t('wind.calmSection') : '')}</div>
        </div>
      </div>
      <label className="fld">
        <span>{t('wind.typical')}</span>
        <select
          value={matched}
          onChange={(e) => {
            const p = WIND_PRESETS.find((q) => q.id === e.target.value);
            if (p) engine.setWind(p.speed, p.deg);
          }}
        >
          <option value="" disabled>
            {t('wind.choose')}
          </option>
          {WIND_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {t('wind.' + p.id)}
            </option>
          ))}
        </select>
      </label>
      <label className="fld">
        <span className="top2">
          <span>{t('wind.dir')}</span>
          <output>{Math.round(deg)}°</output>
        </span>
        <input type="range" min={0} max={359} step={1} value={Math.round(deg)} onChange={(e) => engine.setWind(speed, +e.target.value)} />
      </label>
      <label className="fld">
        <span className="top2">
          <span>{t('wind.speed')}</span>
          <output>{fmt(speed, 1)} m/s</output>
        </span>
        <input type="range" min={0} max={12} step={0.1} value={speed} onChange={(e) => engine.setWind(+e.target.value, deg)} />
      </label>
      <p className="hint">{sec ? t('wind.hintSection') : t('wind.hintPlan')}</p>
      <p className="hint">{t('wind.typicalNote')}</p>
    </section>
  );
}

/* -------------------------------------------------------------- overlays */
function Overlays({ engine, ui }: Props) {
  const t = useT();
  const chk = (k: 'particles' | 'arrows' | 'dead' | 'labels', label: string) => (
    <label className="chk">
      <input type="checkbox" checked={ui[k]} onChange={(e) => engine.setOverlay(k, e.target.checked)} /> {label}
    </label>
  );
  return (
    <section className="blk">
      <h2>{t('ov.title')}</h2>
      <div className="row2">
        {chk('particles', t('ov.streaks'))}
        {chk('arrows', t('ov.arrows'))}
        {chk('dead', t('ov.dead'))}
        {chk('labels', t('ov.labels'))}
        <label className="chk">
          <input type="checkbox" checked={ui.phongThuy} onChange={(e) => engine.setPhongThuy(e.target.checked)} /> {t('ov.pt')}
        </label>
      </div>
      <label className="fld">
        <span className="top2">
          <span>{t('ov.thr')}</span>
          <output>{fmt(ui.deadThr, 2)} m/s</output>
        </span>
        <input type="range" min={0.02} max={0.5} step={0.01} value={ui.deadThr} onChange={(e) => engine.setDeadThr(+e.target.value)} />
      </label>
    </section>
  );
}

/* ------------------------------------------------------------ feng shui */
const FS_MARK = { ok: '✓', attention: '!', info: 'i' } as const;

function FengShui({ ui }: Pick<Props, 'ui'>) {
  const t = useT();
  if (!ui.phongThuy) return null;
  const fs = ui.fengShui;
  return (
    <section className="blk">
      <h2>{t('fs.title')}</h2>
      <p className="note">
        <b>{t('fs.disclaimer', { n: 4 })}</b>
      </p>
      {!fs && <p className="note">{ui.mode === 'section' ? t('fs.needPlan') : t('fs.noRooms')}</p>}
      {fs &&
        fs.rules.map((r) => (
          <details key={r.id} className={'fsrule fs-' + r.status} open={r.status === 'attention'}>
            <summary>
              <span className="fsmark" aria-hidden="true">
                {FS_MARK[r.status]}
              </span>
              <span className="fstitle">{t(`fs.${r.id}.title`)}</span>
              <span className="fsstat">{t('fs.status.' + r.status)}</span>
            </summary>
            <p className="note">
              <b>{t(r.key, r.vars)}</b>
            </p>
            {r.more && <p className="note">{t(r.more.key, r.more.vars)}</p>}
            <p className="note">{t(`fs.${r.id}.tradition`)}</p>
            <p className="note fssrc">
              {t('fs.sources')}{' '}
              {FS_SOURCES[r.id].map((src, i) => (
                <span key={src.url}>
                  {i > 0 && '; '}
                  <a href={src.url} target="_blank" rel="noopener noreferrer">
                    {src.title}
                  </a>
                </span>
              ))}
            </p>
            <p className="note">{t(`fs.${r.id}.physics`)}</p>
          </details>
        ))}
      {fs && (
        <details className="fsrule">
          <summary>
            <span className="fstitle">{t('fs.nc.title')}</span>
          </summary>
          <ul className="fsnc">
            {fs.notChecked.map((id) => (
              <li key={id}>{t(`fs.nc.${id}`)}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ sweep */
const SWEEP_SECONDS = [30, 60, 120];

function Sweep({ engine, ui }: Props) {
  const t = useT(),
    lang = useLang();
  const res = ui.sweepResult,
    sum = res ? summarise(res.rows) : null;
  const label = (r: { deg: number }) => `${compass(r.deg, lang)} ${Math.round(r.deg)}°`;
  const ranked = res ? [...res.rows].filter((r) => r.score).sort((a, b) => b.score!.score - a.score!.score) : [];
  return (
    <section className="blk">
      <h2>{t('sweep.title')}</h2>
      <p className="hint">{t('sweep.hint')}</p>
      <div className="row2">
        <label className="fld">
          <span>{t('sweep.dirs')}</span>
          <select value={ui.sweepCount} disabled={!!ui.sweep} onChange={(e) => engine.setSweepOptions(+e.target.value as 8 | 16, ui.sweepSec)}>
            <option value={8}>8</option>
            <option value={16}>16</option>
          </select>
        </label>
        <label className="fld">
          <span>{t('sweep.len')}</span>
          <select value={ui.sweepSec} disabled={!!ui.sweep} onChange={(e) => engine.setSweepOptions(ui.sweepCount, +e.target.value)}>
            {SWEEP_SECONDS.map((v) => (
              <option key={v} value={v}>
                {v} s
              </option>
            ))}
          </select>
        </label>
      </div>
      {ui.sweep ? (
        <div>
          <div className="bar">
            <i style={{ width: (ui.sweep.progress * 100).toFixed(1) + '%' }} />
          </div>
          <div className="btnrow" style={{ marginTop: 6, alignItems: 'center' }}>
            <span className="note">{t('sweep.running', { i: ui.sweep.index + 1, n: ui.sweep.total, dir: label({ deg: ui.sweep.deg }) })}</span>
            <button type="button" className="btn sm" onClick={engine.cancelSweep}>
              {t('cmp.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="btnrow">
          <button type="button" className="btn sm" onClick={engine.startSweep}>
            {t('sweep.run')}
          </button>
        </div>
      )}
      {ui.sweepMsg && <p className="note">{ui.sweepMsg}</p>}
      {res && sum && (
        <>
          <WindRose rows={res.rows} onPick={(deg) => engine.setWind(res.speed, deg)} />
          <p className="note">
            <b>
              {t('sweep.summary', {
                best: label(sum.best),
                bs: sum.best.score!.score,
                worst: label(sum.worst),
                ws: sum.worst.score!.score,
                spread: sum.spread
              })}
            </b>
          </p>
          {sum.spread >= 25 && <p className="note">{t('sweep.sensitive')}</p>}
          {sum.spread < 10 && <p className="note">{t('sweep.robust')}</p>}
          <div className="tablewrap">
            <table className="m">
              <thead>
                <tr>
                  <th>{t('sweep.from')}</th>
                  <th>{t('cmp.score')}</th>
                  <th>{t('tbl.fresh')}</th>
                  <th>{t('tbl.dead')}</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((r) => (
                  <tr key={r.deg} className="clickrow" onClick={() => engine.setWind(res.speed, r.deg)}>
                    <td>{label(r)}</td>
                    <td>{r.score!.score}</td>
                    <td>{pct(r.score!.flush)}</td>
                    <td>{pct(r.score!.dead)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">{t('sweep.note', { speed: fmt(res.speed, 1), sec: res.seconds })}</p>
        </>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- rooms */
/** Two significant figures: the model does not support more. */
const fmtRough = (v: number): string => (v > 0 ? '~' + fmt(Number(v.toPrecision(2)), 0) : '0');

function Rooms({ ui }: Pick<Props, 'ui'>) {
  const t = useT(),
    lang = useLang();
  const sc = ui.score;
  let chip = { text: t('chip.none'), cls: 'chip' };
  if (sc) {
    if (ui.dirty) chip = { text: t('chip.edited'), cls: 'chip warn' };
    else if (ui.t < ui.testT) chip = { text: t('chip.settling', { t: fmt(ui.t, 0), T: ui.testT }), cls: 'chip warn' };
    else chip = { text: t('chip.settled'), cls: 'chip good' };
  }
  const note = !sc ? t('rooms.noteNone') : ui.dirty ? t('rooms.noteDirty') : t('rooms.noteOk');
  return (
    <section className="blk">
      <h2>{t('rooms.title')}</h2>
      <div className="score">
        <span className="num">{sc ? sc.score : '--'}</span>
        <span className="of">{t('rooms.of')}</span>
        <span className={chip.cls}>{chip.text}</span>
      </div>
      <div className="bar" aria-hidden="true">
        <i style={{ width: sc ? sc.score + '%' : 0 }} />
      </div>
      <div className="kpis">
        <div className="kpi">
          <span>{t('kpi.flush')}</span>
          <b>{sc ? pct(sc.flush) : '-'}</b>
        </div>
        <div className="kpi">
          <span>{t('kpi.dead')}</span>
          <b>{sc ? pct(sc.dead) : '-'}</b>
        </div>
        <div className="kpi">
          <span>{t('kpi.comfort')}</span>
          <b>{sc ? pct(sc.comfort) : '-'}</b>
        </div>
        <div className="kpi">
          <span>{t('kpi.age')}</span>
          <b>{sc ? fmt(sc.age, 0) + ' s' : '-'}</b>
        </div>
      </div>
      {ui.insights.length > 0 && (
        <div className="insights" aria-live="polite">
          <h3>{t('insight.title')}</h3>
          <ul>
            {ui.insights.map((i, k) => (
              <li key={i.key + k} className={'ins-' + i.tone}>
                {t(i.key, i.vars)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {sc && ui.flow.rooms.length > 0 && (
        <details className="blk">
          <summary>{t('flow.title')}</summary>
          <p className="hint">{t('flow.hint')}</p>
          {ui.blockage > BLOCKAGE_MAX && <p className="note">{t('flow.blocked', { pct: Math.round(ui.blockage * 100) })}</p>}
          <div className="tablewrap">
            <table className="m">
              <thead>
                <tr>
                  <th>{t('tbl.room')}</th>
                  <th>{t('flow.ach')}</th>
                </tr>
              </thead>
              <tbody>
                {ui.flow.rooms.map((r) => (
                  <tr key={r.id}>
                    <td>{ui.stats.find((x) => x.id === r.id)?.name ?? r.id}</td>
                    <td>{fmtRough(r.ach)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="tablewrap">
            <table className="m">
              <thead>
                <tr>
                  <th>{t('flow.opening')}</th>
                  <th>m</th>
                  <th>{t('flow.in')}</th>
                  <th>{t('flow.out')}</th>
                </tr>
              </thead>
              <tbody>
                {ui.flow.openings.map((o, k) => (
                  <tr key={k}>
                    <td>{compass(o.facing, lang)}</td>
                    <td>{fmt(o.width, 1)}</td>
                    <td>{fmt(o.inflow, 2)}</td>
                    <td>{fmt(o.outflow, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="tablewrap">
        <table className="m">
          <thead>
            <tr>
              <th>{t('tbl.room')}</th>
              <th>m&sup2;</th>
              <th>m/s</th>
              <th>{t('tbl.dead')}</th>
              <th>{t('tbl.fresh')}</th>
              <th>+K</th>
              <th>T90</th>
            </tr>
          </thead>
          <tbody>
            {sc &&
              ui.stats.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{fmt(r.area, 0)}</td>
                  <td>{fmt(r.speed, 2)}</td>
                  <td>{pct(r.dead)}</td>
                  <td>{pct(r.fresh)}</td>
                  <td>{fmt(r.temp, 1)}</td>
                  <td>{r.t90 === null ? '-' : fmt(r.t90, 0) + ' s'}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p className="note">{note}</p>
      <p className="formula">{t('rooms.formula')}</p>
    </section>
  );
}

/* --------------------------------------------------------------- compare */
interface Metric {
  label: string;
  get: (r: TestResult) => number;
  show: (v: number) => string;
  good: 1 | -1 | 0;
  kind: 'pct' | 'score' | 'speed' | 'secs' | 't90';
}
const METRICS: Metric[] = [
  { label: 'cmp.score', get: (r) => r.sc!.score, show: (v) => fmt(v, 0), good: 1, kind: 'score' },
  { label: 'cmp.flush', get: (r) => r.sc!.flush, show: pct, good: 1, kind: 'pct' },
  { label: 'cmp.dead', get: (r) => r.sc!.dead, show: pct, good: -1, kind: 'pct' },
  { label: 'cmp.comfort', get: (r) => r.sc!.comfort, show: pct, good: 1, kind: 'pct' },
  { label: 'cmp.speed', get: (r) => r.sc!.speed, show: (v) => fmt(v, 2) + ' m/s', good: 0, kind: 'speed' },
  { label: 'cmp.age', get: (r) => r.sc!.age, show: (v) => fmt(v, 0) + ' s', good: -1, kind: 'secs' },
  { label: 'cmp.t90', get: (r) => (r.sc!.worstT90 === null ? r.T * 1.0001 : r.sc!.worstT90), show: (v) => fmt(v, 0) + ' s', good: -1, kind: 't90' }
];

function delta(m: Metric, A: TestResult, B: TestResult, t: (k: string) => string) {
  if (m.kind === 't90' && A.sc!.worstT90 === null && B.sc!.worstT90 === null) return <span className="muted">-</span>;
  const dv = m.get(B) - m.get(A);
  if (Math.abs(dv) < 1e-9) return <span className="muted">{t('cmp.same')}</span>;
  const txt =
    (dv > 0 ? '+' : '') +
    (m.kind === 'pct' ? Math.round(dv * 100) + ' ' + t('cmp.pts') : m.kind === 'score' ? fmt(dv, 0) : m.kind === 'speed' ? fmt(dv, 2) : fmt(dv, 0) + ' s');
  const cls = m.good === 0 || (m.kind === 'score' && Math.abs(dv) <= SCORE_NOISE) ? 'muted' : dv * m.good > 0 ? 'good' : 'bad';
  return <span className={cls}>{txt}</span>;
}

function Compare({ engine, ui }: Props) {
  const t = useT(),
    lang = useLang();
  const { A, B } = ui.slots,
    testing = ui.test;
  const cell = (m: Metric, r: TestResult | null) => {
    if (!r || !r.sc) return '-';
    if (m.kind === 't90' && r.sc.worstT90 === null) return '> ' + fmt(r.T, 0) + ' s';
    return m.show(m.get(r));
  };
  const wind = (r: TestResult | null) => (r ? `${fmt(r.wind.speed, 1)} m/s ${compass(r.wind.deg, lang)}` : '-');
  return (
    <section className="blk">
      <h2>{t('cmp.title')}</h2>
      <p className="hint">{t('cmp.hint')}</p>
      <div className="row2">
        <label className="fld">
          <span>{t('cmp.length')}</span>
          <select value={ui.testT} onChange={(e) => engine.setTestT(+e.target.value)}>
            {[60, 120, 180, 300].map((v) => (
              <option key={v} value={v}>
                {v} s
              </option>
            ))}
          </select>
        </label>
        <div className="fld">
          <span>&nbsp;</span>
          <div className="btnrow">
            <button type="button" className="btn sm" disabled={!!testing} onClick={() => engine.startTest('A')}>
              {t('cmp.testA')}
            </button>
            <button type="button" className="btn sm" disabled={!!testing} onClick={() => engine.startTest('B')}>
              {t('cmp.testB')}
            </button>
          </div>
        </div>
      </div>
      {testing && (
        <div>
          <div className="bar">
            <i style={{ width: Math.min(100, (ui.t / testing.T) * 100).toFixed(1) + '%' }} />
          </div>
          <div className="btnrow" style={{ marginTop: 6, alignItems: 'center' }}>
            <span className="note">{t('cmp.testing', { slot: testing.slot, t: fmt(ui.t, 0), T: testing.T })}</span>
            <button type="button" className="btn sm" onClick={engine.cancelTest}>
              {t('cmp.cancel')}
            </button>
          </div>
        </div>
      )}
      <p className="note">{ui.cmpMsg}</p>
      {(A || B) && (
        <div className="tablewrap">
          <table className="m">
            <thead>
              <tr>
                <th></th>
                <th>A</th>
                <th>B</th>
                <th>{t('cmp.vs')}</th>
              </tr>
            </thead>
            <tbody>
              {METRICS.map((m) => (
                <tr key={m.label}>
                  <td>{t(m.label)}</td>
                  <td>{cell(m, A)}</td>
                  <td>{cell(m, B)}</td>
                  <td>{A?.sc && B?.sc ? delta(m, A, B, t) : null}</td>
                </tr>
              ))}
              <tr>
                <td>{t('cmp.wind')}</td>
                <td>{wind(A)}</td>
                <td>{wind(B)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {A?.sc && B?.sc && Math.abs(B.sc.score - A.sc.score) <= SCORE_NOISE && <p className="note">{t('cmp.close', { n: SCORE_NOISE })}</p>}
      {A && B && Math.abs(A.T - B.T) > 1 && <p className="note">{t('cmp.lengths', { a: fmt(A.T, 0), b: fmt(B.T, 0) })}</p>}
      <div className="btnrow">
        <button type="button" className="btn sm" disabled={!A} onClick={() => engine.loadSlot('A')}>
          {t('cmp.loadA')}
        </button>
        <button type="button" className="btn sm" disabled={!B} onClick={() => engine.loadSlot('B')}>
          {t('cmp.loadB')}
        </button>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- boards */
function BoardRow({ engine, b, last }: { engine: Engine; b: UiState['boards'][number]; last: boolean }) {
  const t = useT();
  const [name, setName] = useState(b.name);
  useEffect(() => setName(b.name), [b.name]);
  const commit = () => {
    if (name.trim() && name !== b.name) engine.renameBoard(b.id, name);
    else setName(b.name);
  };
  return (
    <li className={b.active ? 'on' : ''}>
      <div className="boardrow">
        <button
          type="button"
          className="pick"
          aria-pressed={b.active}
          aria-label={`${t('boards.title')}: ${b.name}`}
          onClick={() => engine.selectBoard(b.id)}
        />
        <input
          value={name}
          maxLength={60}
          aria-label={t('boards.name')}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
      </div>
      <div className="note mono">
        {fmt(b.w, 1)} × {fmt(b.h, 1)} m · {t('boards.' + b.mode)}
        {b.linkName && <> · {t('boards.follows', { name: b.linkName })}</>}
      </div>
      <div className="btnrow">
        <button type="button" className="btn sm" onClick={() => engine.focusBoard(b.id)}>
          {t('boards.focus')}
        </button>
        <button type="button" className="btn sm" onClick={() => engine.duplicateBoard(b.id)}>
          {t('boards.duplicate')}
        </button>
        {b.link ? (
          <button type="button" className="btn sm" onClick={() => engine.unlinkBoard(b.id)}>
            {t('boards.unlink')}
          </button>
        ) : (
          <button type="button" className="btn sm" onClick={() => engine.linkBoard(b.id)}>
            {t('boards.link')}
          </button>
        )}
        <button type="button" className="btn sm" disabled={last} onClick={() => engine.deleteBoard(b.id)}>
          {t('boards.delete')}
        </button>
      </div>
    </li>
  );
}

function Boards({ engine, ui }: Props) {
  const t = useT();
  return (
    <section className="blk">
      <h2>{t('boards.title')}</h2>
      <p className="hint">{t('boards.hint')}</p>
      <ul className="boardlist">
        {ui.boards.map((b) => (
          <BoardRow key={b.id} engine={engine} b={b} last={ui.boards.length < 2} />
        ))}
      </ul>
      <div className="btnrow">
        <button type="button" className="btn sm" disabled={ui.boards.length >= MAX_BOARDS} onClick={engine.newBoard}>
          {t('boards.new')}
        </button>
      </div>
      <p className="note">{t('boards.max', { n: MAX_BOARDS })}</p>
      <div className="btnrow">
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            if (window.confirm(t('boards.resetConfirm'))) engine.resetProject();
          }}
        >
          {t('boards.reset')}
        </button>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- board */
function BoardField({
  label,
  value,
  min,
  max,
  disabled,
  onCommit
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const v = parseFloat(text ?? '');
    setText(null);
    if (Number.isFinite(v)) onCommit(v);
  };
  return (
    <label className="fld">
      <span>{label}</span>
      <input
        type="number"
        step={0.5}
        min={min}
        max={max}
        disabled={disabled}
        value={text ?? String(Math.round(value * 10) / 10)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

function Board({ engine, ui }: Props) {
  const t = useT();
  const c = ui.cellSize,
    sec = ui.mode === 'section';
  return (
    <>
      <div className="row2">
        <BoardField
          label={t('board.w')}
          value={ui.W * c}
          min={GRID_MIN.W * c}
          max={GRID_MAX.W * c}
          disabled={sec}
          onCommit={(v) => engine.setBoard(v, ui.H * c)}
        />
        <BoardField
          label={t('board.h')}
          value={ui.H * c}
          min={GRID_MIN.H * c}
          max={GRID_MAX.H * c}
          disabled={sec}
          onCommit={(v) => engine.setBoard(ui.W * c, v)}
        />
      </div>
      <p className="hint">{sec ? t('board.noteSection') : t('board.note')}</p>
    </>
  );
}

/* --------------------------------------------------------------- layouts */
const CELLS = [0.1, 0.125, 0.2, 0.25, 0.5];
function Layouts({ engine, ui }: Props) {
  const t = useT();
  const presets = PRESETS[ui.mode];
  const [picked, setPicked] = useState('');
  const current = presets.find((p) => p.id === picked) ?? presets[0];
  const cells = CELLS.includes(ui.cellSize) ? CELLS : [...CELLS, ui.cellSize].sort((a, b) => a - b);
  return (
    <section className="blk">
      <h2>{t('lay.title')}</h2>
      <div className="row2">
        <label className="fld">
          <span>{t('lay.example')}</span>
          <select value={current.id} onChange={(e) => setPicked(e.target.value)}>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {t(`preset.${p.id}.name`)}
              </option>
            ))}
          </select>
        </label>
        <div className="fld">
          <span>&nbsp;</span>
          <button type="button" className="btn sm" onClick={() => engine.loadPreset(current.id)}>
            {t('lay.load')}
          </button>
        </div>
        <label className="fld">
          <span>{t('lay.cell')}</span>
          <select value={ui.cellSize} onChange={(e) => engine.setCellSize(+e.target.value)}>
            {cells.map((c) => (
              <option key={c} value={c}>
                {c.toFixed(c === 0.125 ? 3 : 2)} m
              </option>
            ))}
          </select>
        </label>
      </div>
      <Board engine={engine} ui={ui} />
      <p className="note">
        <b>{t('lay.notice')}</b> {t(`preset.${current.id}.note`)}
      </p>
      <p className="hint">
        {t('lay.domain', { w: fmt(ui.W * ui.cellSize, 1), h: fmt(ui.H * ui.cellSize, 1) })} {ui.mode === 'section' ? t('lay.section') : t('lay.plan')}
      </p>
    </section>
  );
}

/* --------------------------------------------------------------- physics */
type PhysKey = keyof UiState['phys'];
const PHYS: { k: PhysKey; label: string; min: number; max: number; step: number; out: (v: number) => string }[] = [
  { k: 'mixing', label: 'phys.mixing', min: 0, max: 0.15, step: 0.005, out: (v) => fmt(v, 3) + ' m²/s' },
  { k: 'swirl', label: 'phys.swirl', min: 0, max: 2, step: 0.05, out: (v) => fmt(v, 2) },
  { k: 'fanSpeed', label: 'phys.fanSpeed', min: 0.5, max: 8, step: 0.1, out: (v) => fmt(v, 1) + ' m/s' },
  { k: 'heatDT', label: 'phys.heatDT', min: 5, max: 40, step: 1, out: (v) => '+' + v + ' K' },
  { k: 'gain', label: 'phys.gain', min: 0, max: 80, step: 1, out: (v) => Math.round(v) + ' W/m²' },
  { k: 'ceilH', label: 'phys.ceilH', min: 2.2, max: 5, step: 0.1, out: (v) => fmt(v, 1) + ' m' }
];

function Physics({ engine, ui }: Props) {
  const t = useT();
  return (
    <details className="blk">
      <summary>{t('phys.title')}</summary>
      <div className="row2">
        {PHYS.map((p) => (
          <label key={p.k} className="fld">
            <span className="top2">
              <span>{t(p.label)}</span>
              <output>{p.out(ui.phys[p.k])}</output>
            </span>
            <input type="range" min={p.min} max={p.max} step={p.step} value={ui.phys[p.k]} onChange={(e) => engine.setPhys(p.k, +e.target.value)} />
          </label>
        ))}
      </div>
      <p className="note">{t('phys.note')}</p>
    </details>
  );
}

/* ------------------------------------------------------------------ code */
function Code({ engine, ui }: Props) {
  const t = useT();
  return (
    <details className="blk">
      <summary>{t('code.title')}</summary>
      <textarea
        spellCheck={false}
        aria-label={t('code.label')}
        placeholder={t('code.placeholder')}
        value={ui.codeText}
        onChange={(e) => engine.setCodeText(e.target.value)}
      />
      <div className="btnrow">
        <button type="button" className="btn sm" onClick={engine.exportCode}>
          {t('code.export')}
        </button>
        <button type="button" className="btn sm" onClick={() => void engine.copyCode()}>
          {t('code.copy')}
        </button>
        <button type="button" className="btn sm" onClick={engine.importCode}>
          {t('code.import')}
        </button>
      </div>
      <p className="note">{ui.codeMsg}</p>
    </details>
  );
}

const TAB_ICON: Record<string, string> = {
  boards: 'M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z',
  wind: 'M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h6',
  results: 'M5 19V11M12 19V5M19 19v-6',
  compare: 'M8 5v14M16 5v14M4 9l4-4 4 4M12 15l4 4 4-4',
  layouts: 'M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4'
};
const TABS = ['boards', 'wind', 'results', 'compare', 'layouts'] as const;
type TabId = (typeof TABS)[number];

export function Side({ engine, ui, open }: Props & { open: boolean }) {
  const t = useT();
  const [tab, setTab] = useState<TabId>('wind');
  return (
    <aside className="side" hidden={!open}>
      <div className="tabs" role="tablist" aria-label={t('tab.label')}>
        {TABS.map((id) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls="sidepanel" onClick={() => setTab(id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={TAB_ICON[id]} />
            </svg>
            <span>{t(`tab.${id}`)}</span>
          </button>
        ))}
      </div>
      <div className="tabpanel" id="sidepanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'boards' && <Boards engine={engine} ui={ui} />}
        {tab === 'wind' && (
          <>
            <Wind engine={engine} ui={ui} />
            <Overlays engine={engine} ui={ui} />
            <Physics engine={engine} ui={ui} />
          </>
        )}
        {tab === 'results' && (
          <>
            <Rooms ui={ui} />
            <FengShui ui={ui} />
          </>
        )}
        {tab === 'compare' && (
          <>
            <Compare engine={engine} ui={ui} />
            <Sweep engine={engine} ui={ui} />
          </>
        )}
        {tab === 'layouts' && (
          <>
            <Layouts engine={engine} ui={ui} />
            <Code engine={engine} ui={ui} />
          </>
        )}
      </div>
    </aside>
  );
}
