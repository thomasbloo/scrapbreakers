# Scrapbreakers

Build a combat robot from the wrecks of its opponents. Drive it yourself. Fight until it breaks.
The full design is in [CLAUDE.md](CLAUDE.md).

## Current milestone: M1, playable duel

One arena, three rigs, one enemy, instant rematch. **Waiting for a real phone playtest.** M2 has not been started.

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

The Rammer also aims its charge partly ahead of a moving target, otherwise driving in circles was completely safe.
The chevrons always show the real line. If crowded twice in a row it charges from close range.

### Checks

`npm ci`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run smoke` for a multi-touch run of the
production bundle in Chromium (needs Playwright). `npm run balance` prints win rates and fight lengths for the scripted drivers.
`npm run build:phone` writes a single self-contained HTML file to `dist-phone/`.

Not checked: any real phone, real-device frame rate, Safari and Firefox.

### Open questions for the playtest

- Do you want a rematch before there is any reward? With which rig?
- How long do your fights last? Scripted drivers take about 12 to 31 seconds. The target is 30 to 60.
- Can you tell why you dodged or got hit?
- Is the Gunner too fragile? Three clean charges destroy it.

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
