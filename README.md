# Crossdraft

Draw a floor plan or a section, choose the wind, press Start, and watch air move through the rooms.
A static Next.js (App Router, TypeScript) site with no backend. Indicative 2D airflow, **not CFD**.

![Crossdraft showing wind flowing through a drawn room in Plan view](docs/assets/crossdraft-main.png)

## Features
- Plan view (top-down) and Section view (side view with gravity and buoyancy)
- Tools: wall, line, room, block, opening, fan, heater, erase. Undo and redo.
- Wind dial and speed (m/s, with Beaufort label); wind comes from any direction
- Views: fresh air, speed, air age, temperature. Overlays: flow streaks, arrows, dead zones.
- Per-room metrics: area, mean speed, dead-zone %, fresh-air %, temperature rise, time to 90% fresh, plus a 0-100 score
- A/B tests: run a fixed-length test into slot A or B and compare layouts
- Example layouts, layout code export/import, hover probe
- Wind-direction sweep: tests the layout from 8 or 16 directions and draws a wind rose of scores
- Screen / plant / curtain tool (air passes but slows), to test remedies such as a bình phong
- Plain-language insights per room ("R2 stays stale: only one opening")
- Typical Vietnamese wind presets (monsoon and summer breeze), clearly labelled as not site data
- Opt-in feng shui checks (Phong Thuy in Vietnamese): a closed list of four airflow rules (front-to-back line, entrance buffer, wind and openings, stagnant air), each with what tradition says next to what the simulation measured. No luck score, and it lists what it does not check
- Share a design with a link (the layout is stored in the URL)
- English and Vietnamese UI (the Vietnamese text still needs a native-speaker review)
- Light and dark theme (sun/moon switch in the header, follows the OS by default)

## Run
```bash
npm install
npm run dev          # http://localhost:3000
```

## Develop
```bash
npm test             # vitest: solver physics + layout-code tests (about 45 s, the solver suites run in parallel)
npm run typecheck
npm run build        # static export to out/
```

## Project layout
- `lib/`: solver (`sim.ts`), layout codes and share links (`layout.ts`), canvas engine (`engine.ts`), drawing helpers, presets, insights, Phong Thuy checks, wind presets, translations (`i18n.ts`)
- `components/`: React UI (`App`, `Stage`, `Side`, `ThemeToggle`, `LangToggle`)
- `app/`: Next.js layout, page and global CSS
- `tests/`: vitest suites
- `legacy/`: the original single-file version, kept for reference

## Deploy (free)
`next.config.mjs` uses `output: 'export'`, so `npm run build` writes a static site to `out/`.
Serve that folder from GitHub Pages, Cloudflare Pages, Netlify or Vercel.

Browser tests: `npm run build && npm run e2e` (first time: `npx playwright install chromium`).

Docker: `docker compose up --build` serves it with nginx on http://localhost:8080.

Branches: every push to `main` goes to production: GitHub Actions runs CI and, if it passes, deploys to Vercel. Vercel's own deploy of `main` is turned off in `vercel.json`, so nothing reaches production without CI; other branches still get previews. `develop` is still the default branch, and pull requests into `main` must come from it. The deploy needs the repository secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`.

## How it works
The full explanation, with the equations and the limits, is in [docs/ALGORITHMS.md](docs/ALGORITHMS.md). In short:
- Incompressible "stable fluids" solver (Stam) on a padded grid: advect, project (SOR pressure solve), advect scalars.
- Scalars: fresh air (tracer), air age, temperature. Section view adds Boussinesq buoyancy.
- Walls are solid cells; openings are fluid cells that also split rooms for metrics.
- Score = 50 x flushed + 30 x (1 - dead zone) + 20 x comfort. Dead zones do not count as comfortable, and gaps of 5 points or less are a tie.

## Limitations (read before quoting a number)
- 2D only. A plan has no flow over the roof, so indoor speeds and deflection are overstated.
- Use it to compare layouts, not to certify them. For real accuracy use OpenFOAM or similar.
- Layouts are saved in your browser only (localStorage).

## License
See `LICENSE`.