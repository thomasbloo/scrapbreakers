# Scrapbreakers

Build a combat robot from the wrecks of its opponents. Drive it yourself. Fight until it breaks.
The full design is in [CLAUDE.md](CLAUDE.md).

## Current milestone: M1, playable duel

One arena, three rigs, one enemy, instant rematch. M2 has not been started.

**First phone playtest (Thomas, build M1-3e4b690):** great overall, controls satisfying except boost.

| Observation | Status |
| --- | --- |
| Boost did not feel responsive | Tuned, waiting for a second phone test |
| Gunner a bit too easy once learned | Open |
| Juggernaut spikes feel like trading blows | Open |

### How to play

| | Phone (landscape) | Desktop |
| --- | --- | --- |
| Steer | Drag anywhere on the left half | WASD or arrows |
| Slash, brake or gun | Large right button | Mouse button, aim with the cursor |
| Boost | Smaller right button | Space |
| Pause | Top right | Escape |

Floor chevrons show the Rammer's charge. Amber means it is still aiming. Red means its heading is locked, so move.

### Numbers changed from the brief

Scripted drivers finished fights in 5 to 10 seconds with the original values, so three were tuned.
All of them live in `src/config/tuning.ts`.

| Value | Brief | Now | Why |
| --- | ---: | ---: | --- |
| Rammer HP | 100 | 220 | Fights ended before a second charge |
| Cannon damage | 9 | 8 | It matched the blade's damage from a safe distance |
| Rammer opening | none | no charge for 1.4 s | Time to start moving |

Boost keeps the brief's speed, length and cooldown, but the nose now swings to the stick 2.4 times faster than normal
during it. Before, a sideways boost gained no sideways distance at all. A press up to 0.3 s early is remembered,
the button's touch area is larger, and it shakes when pressed too early.

The Rammer also aims its charge partly ahead of a moving target, otherwise driving in circles was completely safe.
The chevrons always show the real line. If crowded twice in a row it charges from close range.

### Checks

`npm ci`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run smoke` for a multi-touch run of the
production bundle in Chromium (needs Playwright). `npm run balance` prints win rates and fight lengths for the scripted drivers.
`npm run build:phone` writes a single self-contained HTML file to `dist-phone/`.

Not checked: real-device frame rate, the boost change on a phone, Safari and Firefox.

### Open questions for the playtest

- How long do your fights last? Scripted drivers take about 12 to 31 seconds. The target is 30 to 60.
- Does boost now go where you push the stick, when you press it?
- With a better boost, does the Juggernaut still trade blows, and is the Gunner still too easy?

### Left out of M1

Sound and vibration. Neither was requested, and there is no music by design.

## Code map

| Folder | Role |
| --- | --- |
| `src/config` | Every gameplay number |
| `src/sim` | Fixed 60 Hz duel, physics, damage rules, AI. No DOM or rendering |
| `src/input` | Touch ownership, keyboard and mouse, turned into one command |
| `src/render` | Three.js scene, generated models, camera, effects |
| `src/ui` | HUD, menus, results |
| `src/app` | Fixed-step loop and settings |
