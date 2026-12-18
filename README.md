# Moonlit Museum — a tiny stealth heist

[![make.fun](https://make.fun/badge/best-stealth-game-20261216-1200.svg)](https://make.fun/bounty/best-stealth-game-20261216-1200) [![rank](https://make.fun/badge/best-stealth-game-20261216-1200/nauquu/moonlit-museum-stealth/rank.svg)](https://make.fun/bounty/best-stealth-game-20261216-1200) [![reward](https://make.fun/badge/best-stealth-game-20261216-1200/nauquu/moonlit-museum-stealth/reward.svg)](https://make.fun/bounty/best-stealth-game-20261216-1200)

Slip through three moonlit museum halls, lift the Star Sapphire, and reach
the garden door unseen. Core loop: read the patrols, stay in cover or
distract a guard, cut the fuse box to kill the laser tripwires, grab the
gem, and escape before dawn.

- **Guards** patrol with sweeping flashlight cones, clipped by walls and
  crates — cover genuinely hides you (real line-of-sight checks).
- **Sneak** (hold Shift) to move quietly and shrink a guard's effective
  vision; walk loudly near a guard and their head turns toward your steps.
- **Pebbles** (mouse click) pull nearby guards to investigate the clatter;
  suspicious guards mark your **last known position** and search there.
- **Laser tripwires** guard the sapphire, wired visibly to a **fuse box** —
  press E beside it to disarm them, or cross a beam and spike detection.
- HUD status pills (HIDDEN / SNEAK / LOOTED / LASERS DISARMED), a live
  minimap, an objective arrow, and an **eye meter** that fills while you
  are seen; full means the alarm ends the night. A dawn timer keeps
  every hall tense, and the perfect-heist screen ranks your run.
- Three hand-built halls (2, 3 and 4 guards), paintings, moonlight pools,
  a red carpet, synthesized sound, title / caught / getaway / perfect-heist
  screens. Original code, art and sound; no libraries, no network requests.

## Play

Open `game/index.html` in a desktop browser, or:

```sh
node serve.ts   # http://localhost:8080
```

Controls: WASD / arrows move · Shift sneak · click toss pebble ·
E cut fuse box · R restart.

## Hand-in

`main.ts` (Node 22) copies `game/` and `screenshots/` to the output
directory and writes `dossier.json` with the vendored make.fun library:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed.

## Technical outline

- **Raycast line-of-sight:** each flashlight cone is a 36-ray fan clipped
  against wall/crate AABBs (slab segment test), so cover genuinely breaks
  vision; guard perception combines cone angle, distance falloff, a
  sneak-shrunk range, and footstep hearing that turns heads.
- **Guard state machine:** patrol waypoints → investigate (pebble clatter /
  loud steps / laser trip) → alert build-up with `?`/`!` state icons and
  last-known-position search markers; detection is a shared meter with
  decay, camera shake and a red vignette near capture.
- **Laser tripwires & fuse box:** segment-crossing tests against armed
  beams, a dashed power wire drawn from fuse box to each emitter so the
  cause-and-effect reads at a glance, and an E-key disarm interaction.
- **Dynamic lighting:** a darkness overlay is punched through with radial
  gradients (flashlight cones, sapphire glow, moonlight skylight pools,
  garden-door light) composited per frame on canvas.
- **Particles & ripples:** dust motes drift inside flashlight beams,
  sparkles orbit the sapphire, pebbles leave trails, and footsteps/pebble
  landings emit expanding sound ripples.
- **Procedural audio:** all sound is synthesized with WebAudio oscillators
  (steps, pebble, gem chime, alarm, win arpeggio) — no audio assets.
- Three hand-built halls, deterministic screenshot poses (`?shot=`),
  zero dependencies, fully offline.
