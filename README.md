# naiamakefun/kestrel-pass

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/naiamakefun/kestrel-pass/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/naiamakefun/kestrel-pass/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**Kestrel Pass** — a mountain courier flies three sorties. Thread the gates, put the cargo on the
marker, get home in one piece.

You fly a Kestrel KR-4 out of a strip in a high valley. Each sortie is a route of glowing gates,
drop markers and a landing back at the field, and each one is scored on gates threaded, cargo
accuracy, how softly you set it down, and how much time and fuel you had left. The valley is
generated from a fixed seed, so the same seed and the same hands give the same flight every time.

Three sorties, one valley:

| # | Sortie | Kind | Route |
|---|--------|------|-------|
| 01 | **Ridge Run** | Circuit | 6 gates up the valley, over the pass, out across Amber Lake and back down the western range, then land |
| 02 | **Valley Drop** | Cargo | 2 gates and 3 drop markers — three crates to put on the markers from low altitude |
| 03 | **Storm Evac** | Night storm | 4 gates in a 9.5 m/s crosswind with gusts, in the dark, on a short fuel load, then land |

## Fly it

```
node serve.ts          # http://localhost:8080
```

Keyboard and mouse, no install, no build step, no network at runtime:

```
W / S          throttle up / down          SPACE   release cargo over a drop marker
↑ / ↓          pitch down / up             G       landing gear
← / →          roll left / right           F       flaps
X              airbrake                    C       camera: chase / cockpit
P              pause                       R       restart the sortie
ENTER          start, and confirm          ESC     back to the roster
```

Mouse: click a sortie card to select it, click again to fly. `1`–`3` pick a sortie directly.

## What the flight model does

`game/src/flight.js` is a fixed-step (1/60 s) arcade model, not a lookup table of animations. Lift
comes from pitch and airspeed, so a stall is a real stall; the wing drops when you bank and the
aircraft turns, so a turn costs altitude; gear and flaps add drag; a throttle setting below cruise
sinks the aircraft, which is what makes a landing possible at all. Touching down hard, on a wing, or
with the gear up damages the aircraft, and enough damage ends the sortie.

`game/src/terrain.js` is the single source of truth for the ground: one height function that the
renderer, the gate placement, the drop markers, the airfield and the crash test all read. The valley
it describes — the river meander, two ranges, the lake, the plateau the strip sits on — is the same
valley the screenshots show, because it is the same function.

`game/src/render.js` is a painter's-algorithm canvas-2D renderer with flat-shaded terrain quads,
a polygon aircraft, and distance fog. No WebGL, no image assets, no fonts to fetch: every pixel in
every screenshot is drawn by code in this repo.

## Screenshots

`shots.json` lists them; `shoot.mjs` renders them from the running game with Playwright, and the
first by name is the cover.

```
node shoot.mjs http://localhost:8080     # rewrites screenshots/ and SHOOT-REPORT.json
node check-net.mjs http://localhost:8080 # flies a sortie and proves nothing is fetched from outside
node --test test/flight.test.mjs         # the flight model, the routes and the shot poses
```

## Packaging

`node main.ts` packages the entry the way the grader does: it copies `game/` and `screenshots/`
beside this file to the output directory and writes `dossier.json`. Outside the grader's container:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22 or newer. Two runs of `main.ts` on the same tree produce byte-identical output.

MIT licensed.
