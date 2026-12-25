# Scrapbreakers

Build a combat robot from the wrecks of its opponents. Drive it yourself. Fight until it breaks.
The full design is in [CLAUDE.md](CLAUDE.md).

## Current milestone: M4, the full run

Six fights on a branching road to a boss, with a service stop after fights 2 and 4, then endless fights for score.
It also has the two additions the owner asked for: arena hazards, and fights against several opponents.
A run saves itself at every step and carries on after closing the page.

M1 and M2 were approved after phone playtests. M3 was merged on the owner's word. Neither M3 nor M4 has a recorded phone playtest.

### How a run works

| Fight | You meet | Then |
| --- | --- | --- |
| 1 | Rammer | |
| 2 | Sidewinder or Marksman | Service stop |
| 3 | Two drones, or the Mauler (elite) | |
| 4 | Bruiser in the spiked pit | Service stop |
| 5 | A three-way, or the Bulwark (elite) | |
| 6 | The Harvester (boss) | Bank the run or keep fighting |
| 7+ | Mixed groups of up to three. Every fifth fight is a champion | Service stop every third win |

- One hull for the whole run, with 15% back after a win. A defeat or a draw ends it, and gear and scrap are gone.
- You start with 10 scrap. A win pays 20, an elite 35, the boss 50. You also take one surviving part, or 12 scrap.
- Outlined parts have 30 durability. A hit on one takes the full amount and passes half to the hull.
- Elites and bosses also give one of three modifiers, kept for the run. As long as you lack one that works with your build, one is offered.
- The shop sells three parts and one modifier, repairs a quarter of the hull for 15, and restocks for 5, then 10, then 15.
- Best run: most wins, then most elites, then the shortest fighting time.
- A fight cut short starts again from its beginning. Rewards and shop shelves stay the same after a reload.

### Hazards

| Arena | What it does | Turn it on them |
| --- | --- | --- |
| Scrapyard | Open floor | |
| Container yard | Solid blocks stop shots and charges | Bait a charge into one |
| Fuel depot | A hit barrel hisses, then explodes | Shoot one beside them |
| Foundry | Presses slam down. A belt drags toward them | Shove or lure them under |
| Furnace hall | Floor vents burn on a rhythm | Cross just after they go out |
| Spiked pit | Small ring, and its walls hurt far more | Knock them into the wall |

Every hazard warns before it hurts, and hurts everyone alike.

### Several opponents

- A team attacks one at a time. From fight 13, two may attack at once.
- In a three-way they also fight each other.
- Each machine in a group has 65% of its usual health and one breakable part.
- **Single fight** in the menu has every opponent, two groups, a three-way, the boss and all six arenas, without playing a run.

### Garage rules

- Sockets: front, left, right, roof, rear. One part each. Up to three spares in storage.
- Fitting over a part sends the old one to storage. If storage is full, the swap is refused. Nothing vanishes silently.
- Each part uses power, and a rig has 8. A build over budget is refused and names a part to take off.
- Two weapon buttons at most, plus boost. The Juggernaut's brake counts as one.
- Weight slows cruise and turning, within limits. The screen shows before and after.
- Undo in the garage goes back to when you opened it. Undo on the road goes back to the last fight, reward included. Selling pays 40% of the part's price.

| Part | Socket | Weight | Power | Effect |
| --- | --- | ---: | ---: | --- |
| Spike rack | Front | 2 | 0 | Automatic ram bonus on the side or rear |
| Swing arm | Front, sides | 3 | 2 | Button. Sweep centred on the side it is fitted to |
| Rotary saw | Sides | 2 | 2 | 4 damage every 0.2 s in contact |
| Burst cannon | Roof, sides | 2 | 3 | Button. All round on the roof, 120° from a side |
| Shove piston | Front | 3 | 2 | Button. Launches what is in front |
| Magnet | Roof | 2 | 3 | Button. Pulls an enemy within 8 m for 0.6 s |
| Mine rack | Rear | 2 | 2 | Every boost leaves a mine |
| Heavy plate | Anywhere but the roof | 3 | 0 | 35% less damage from that side |
| Arc coil | Roof | 2 | 3 | Every fourth hit adds an electric arc |
| Afterburner | Rear | 1 | 2 | Boost lasts 0.12 s longer |

### How to play

| | Phone (landscape) | Desktop |
| --- | --- | --- |
| Steer | Drag anywhere on the left half | WASD or arrows |
| First weapon or brake | Large right button | Left mouse button, aim with the cursor |
| Second weapon | Button above boost, when fitted | Right mouse button or E |
| Boost | Small button beside the large one | Space |
| Pause | Top right | Escape |

Amber on the floor means an enemy is still aiming. Red means it is committed, so move.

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
| Enemy HP in a run | Rammer 180, Sidewinder 170, Mauler 260 | Many fights share one hull |
| Blade against parts | Cuts the side that faces you | The sweep used to clip corner parts, so sparing one was luck |
| Basic repair | 25% of maximum HP | Same as the later shop repair |
| Saw contact | Holds the two robots together until someone boosts | Otherwise they bounced apart after one bite |

M3 decisions the brief left open:

| Choice | Value | Why |
| --- | --- | --- |
| Enemy mine racks | Rammer and Sidewinder may swap one part for them, one live mine each | Makes the mine rack salvageable and the wrecks less predictable |
| Mines | 16 damage, last 14 s, never hurt their owner | Boosting past your own mine should not be a trap |
| Magnet | Stops pulling at 2.4 m | You still have to finish the job |
| Arc coil | 8 damage, 4.5 m | The arc never counts toward the next arc |
| Roof parts | Never on enemies | A roof part could not be hit or spared in flat physics |

M4 decisions the brief left open, in `src/config/run.ts`, `arenas.ts` and `mods.ts`:

| Choice | Value | Why |
| --- | --- | --- |
| Random spare at the start | Removed | The shop now sells the parts enemies never carry |
| Harvester's motors | Salvage as a magnet | They are what does the pulling |
| Bulwark | A piston machine with a shielded nose that turns slowly | The brief gives it a piston but no attack pattern |
| Modifiers | The brief's five, one per build | Each needs its part, except the flywheel and the clamp |
| Endless health | Climbs 6% a fight from fight 13 | Harder groups come first |

### Kept for the final balance pass

Nothing here has been changed yet, as the owner asked.

- Owner, after M2: enemy parts break too easily, and the Gladiator is too strong.
- Scripted Juggernaut drivers reach a boss kill in 14 to 21% of runs, against 36 to 71% for the Gladiator and 50 to 86% for
  the Gunner. With stock gear alone they never beat the Harvester.
- Marksman fights run long, about 77 seconds for scripted drivers. The brief aims for 30 to 60.
- Every new number in M4 is a first guess, prices included.

### Checks

`npm ci`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run smoke` for a multi-touch run of the
production bundle in Chromium (needs Playwright). `npm run balance` and
`npm run balance:run -- <rig>` print win rates and fight lengths for the scripted drivers.
`npm run build:phone` writes a single self-contained HTML file to `dist-phone/`.

The smoke run takes `duel`, `garage`, `run` or `crowd` after an output folder to run one section.

Not checked: anything in M3 or M4 on a real phone, real-device frame rate, Safari and Firefox.

### Open questions for the playtest

- With several opponents, can you tell who is about to attack?
- Do hazards feel like tools, or only like punishment?
- Is the boss readable, and did you go for its motors?
- At the shop, was there something you wanted and could nearly afford?
- After the boss, did you want to keep fighting?
- Does the second weapon button sit well under the thumb, or do you hit boost by mistake?

### Known limits

Saves live in one browser on one device. If the browser blocks saving, the menu says so and a run lasts until the page closes.
Builds made in the free garage are not saved.
The shop, road and boss reuse the garage view, so there is no drawn map of the route.
Your own parts cannot be broken. There is no sound or vibration.

## Code map

| Folder | Role |
| --- | --- |
| `src/config` | Every gameplay number |
| `src/sim` | Fixed 60 Hz duel, physics, damage rules, AI. No DOM or rendering |
| `src/run` | The road, rewards, shop, saving, garage rules and undo. Plain data |
| `src/input` | Touch ownership, keyboard and mouse, turned into one command |
| `src/render` | Three.js scene, generated models, camera, effects |
| `src/ui` | HUD, menus, salvage, shop, garage, results |
| `src/app` | Fixed-step loop and settings |
