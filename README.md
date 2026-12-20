# ember-coast-rescue-20261220

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/Totoiswanto23/ember-coast-rescue-20261220/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/Totoiswanto23/ember-coast-rescue-20261220/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**Ember Coast Rescue** — an original offline flight game for desktop browsers. Sunset on the
Ember Coast: six fishing boats are stranded with empty larders. Pilot the little orange rescue
seaplane, drop a supply crate into each boat's glowing circle (lead your drop — crates drift
east on the evening breeze), thread the golden rings for bonus points, dodge the storm cells,
then splash down gently on the buoy-marked harbour strip before the fuel runs dry.

- **A whole coast, projected in software:** heightfield terrain with a winding shoreline,
  offshore islands, a carved canyon, a volcanic cone, wind turbines, a lighthouse with a
  rotating beam, dusk-lit villages, gulls and glittering sunset water — pure canvas 2D,
  no libraries, no assets, no network requests.
- **Two cameras:** a chase view with the seaplane in frame (spinning prop shimmer, deflecting
  ailerons, nav lights, floats, ground shadow) and a cockpit view with lit instruments —
  attitude indicator, speed, altimeter, throttle and fuel gauges, warning lamps, moving yoke.
- **Full HUD:** compass tape with heading, speed and altitude tapes, objective marker with
  distance and off-screen arrow, coast minimap, throttle/fuel/hull bars, stall, sink-rate
  and low-fuel warnings.
- **Honest arcade flight:** pitch, bank-to-turn, throttle, air brake, stalls, storm
  turbulence, turbine and terrain collisions, crate-drop ballistics with parachutes and a
  splash predictor, gentle-touchdown landing checks, accuracy bonuses and an S–D grade.
- **Synth audio** (engine, wind, chimes, thunder) generated in code — no audio files.

## How to play

| Key | Action |
|---|---|
| W / S or ↑ / ↓ | pitch |
| A / D or ← / → | bank and turn |
| Shift / Ctrl | throttle up / down |
| Hold mouse | steer with the mouse |
| Space or double-click | drop a supply crate |
| B | air brake |
| C | chase ⇄ cockpit camera |
| P / M / R | pause / mute / restart |

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Or serve `game/` with any static file server and open `game/index.html`.
Hand in with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
