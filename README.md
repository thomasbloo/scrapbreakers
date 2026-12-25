# Scrapbreakers

Build a combat robot from the wrecks of its opponents. Drive it yourself. Fight until it breaks.
The full design is in [CLAUDE.md](CLAUDE.md).

## Current milestone: M2, three-fight salvage trial

Pick a rig, beat the Rammer, the Sidewinder and the heavier Mauler on one hull, and fit salvage between fights.
The M1 single duel is still in the menu. M3 has not been started.

M1 was approved and merged after the first phone playtest. The boost, Gunner and Juggernaut changes that
followed from it have not been confirmed on a phone yet.

### How the trial works

- Outlined parts have 30 durability. A hit on one takes the full amount and passes half to the hull.
- A broken part drops off, stops working and is lost. A part you spare is offered after the win.
- After a win you get 15% health back and take one thing: a surviving part, or 12 scrap. If nothing can be fitted, a basic repair is offered too.
- The rig shows the part before you confirm, with weight, speed, turning and power. Undo works until the next fight starts.
- A defeat or a draw ends the trial.

| Part | Mount | Effect |
| --- | --- | --- |
| Spike rack | Front | Automatic ram bonus on the side or rear |
| Rotary saw | Left or right | 4 damage every 0.2 s in contact |
| Heavy plate | Any side | 35% less damage from that side |
| Afterburner | Rear | Boost lasts 0.12 s longer |

### How to play

| | Phone (landscape) | Desktop |
| --- | --- | --- |
| Steer | Drag anywhere on the left half | WASD or arrows |
| Slash, brake or gun | Large right button | Mouse button, aim with the cursor |
| Boost | Smaller right button | Space |
| Pause | Top right | Escape |

Floor chevrons show the Rammer's charge. Amber means it is still aiming. Red means its heading is locked, so move.

### Numbers changed from the brief

Scripted drivers finished fights in 5 to 10 seconds with the original values, so some were tuned.
Others followed from the phone playtest.
All of them live in `src/config/tuning.ts`.

| Value | Brief | Now | Why |
| --- | ---: | ---: | --- |
| Rammer HP | 100 | 220 | Fights ended before a second charge |
| Cannon damage | 9 | 8 aimed by hand, 5 for an auto-aimed tap | Tapping won nearly every fight from a safe distance |
| Juggernaut spike bonus | same everywhere | a quarter on the nose, 1¼ on side or rear | Nose-to-nose rams were an even trade |
| Rammer opening | none | no charge for 1.4 s | Time to start moving |

Boost keeps the brief's speed, length and cooldown, but the nose now swings to the stick 2.4 times faster than normal
during it. Before, a sideways boost gained no sideways distance at all. A press up to 0.3 s early is remembered,
the button's touch area is larger, and it shakes when pressed too early.

The Rammer also aims its charge partly ahead of a moving target, otherwise driving in circles was completely safe.
The chevrons always show the real line. If crowded twice in a row it charges from close range.

M2 decisions the brief left open, in `src/config/parts.ts`:

| Choice | Value | Why |
| --- | --- | --- |
| Trial enemy HP | Rammer 180, Sidewinder 170, Mauler 260 | Three fights share one hull |
| Blade against parts | Cuts the side that faces you | The sweep used to clip corner parts, so sparing one was luck |
| Basic repair | 25% of maximum HP | Same as the later shop repair |
| Saw contact | Holds the two robots together until someone boosts | Otherwise they bounced apart after one bite |

### Checks

`npm ci`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run smoke` for a multi-touch run of the
production bundle in Chromium (needs Playwright). `npm run balance` and
`npm run balance:trial` print win rates and fight lengths for the scripted drivers.
`npm run build:phone` writes a single self-contained HTML file to `dist-phone/`.

Not checked: anything in M2 on a real phone, real-device frame rate, Safari and Firefox.

### Open questions for the playtest

- Do you change your attack angle to spare a part you want? This is the main M2 question.
- Does a fitted part change how you drive the next fight?
- Can you tell when the Sidewinder is about to cut, and which side is safe?
- Is the Gunner too easy? A scripted driver that aims well wins every trial. One that never dodges wins none.
- Gunners rarely get to keep the saw, because it always faces them. Annoying, or fair?

### Known limits

Closing or reloading the page loses the trial (saving is M4). Scrap is only a score until there is a shop.
There is no sound or vibration.

## Code map

| Folder | Role |
| --- | --- |
| `src/config` | Every gameplay number |
| `src/sim` | Fixed 60 Hz duel, physics, damage rules, AI. No DOM or rendering |
| `src/run` | Trial progress, rewards and undo. Plain data |
| `src/input` | Touch ownership, keyboard and mouse, turned into one command |
| `src/render` | Three.js scene, generated models, camera, effects |
| `src/ui` | HUD, menus, salvage, results |
| `src/app` | Fixed-step loop and settings |
