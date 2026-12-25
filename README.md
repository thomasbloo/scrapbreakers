# Scrapbreakers

Build a combat robot from the wrecks of its opponents. Drive it yourself. Fight until it breaks.
The full design is in [CLAUDE.md](CLAUDE.md).

## Current milestone: M3, garage and equipment

Every rig has five sockets, and ten parts fit into them. Between trial fights you can fit, swap, move, store or sell.
A garage in the main menu has all ten parts free, to build a rig and try it against the Rammer.
M4 (route, shop, boss, saving) has not been started.

M1 and M2 were approved after phone playtests and merged. M3 has not been played on a phone yet.

### Garage rules

- Sockets: front, left, right, roof, rear. One part each. Up to three spares in storage.
- Fitting over a part sends the old one to storage. If storage is full, the swap is refused. Nothing vanishes silently.
- Each part uses power, and a rig has 8. A build over budget is refused and names a part to take off.
- Two weapon buttons at most, plus boost. The Juggernaut's brake counts as one.
- Weight slows cruise and turning, within limits. The screen shows before and after.
- Undo steps back through every change since the last fight. Selling pays 40% of the part's price.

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

### How the trial works

- Three fights on one hull: Rammer, Sidewinder, Mauler. You start with stock gear and one random spare in storage.
- Outlined parts have 30 durability. A hit on one takes the full amount and passes half to the hull.
- A broken part drops off, stops working and is lost. A part you spare is offered after the win.
- After a win you get 15% health back and take one thing: a surviving part, or 12 scrap. If everything broke, a basic repair is offered too.
- A defeat or a draw ends the trial.

### How to play

| | Phone (landscape) | Desktop |
| --- | --- | --- |
| Steer | Drag anywhere on the left half | WASD or arrows |
| First weapon or brake | Large right button | Left mouse button, aim with the cursor |
| Second weapon | Button above boost, when fitted | Right mouse button or E |
| Boost | Small button beside the large one | Space |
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

M3 decisions the brief left open:

| Choice | Value | Why |
| --- | --- | --- |
| Random spare at the start of a trial | Swing arm, cannon, piston, magnet or coil | No trial enemy carries these, so they would never turn up before the shop exists |
| Enemy mine racks | Rammer and Sidewinder may swap one part for them, one live mine each | Makes the mine rack salvageable and the wrecks less predictable |
| Mines | 16 damage, last 14 s, never hurt their owner | Boosting past your own mine should not be a trap |
| Magnet | Stops pulling at 2.4 m | You still have to finish the job |
| Arc coil | 8 damage, 4.5 m | The arc never counts toward the next arc |
| Roof parts | Never on enemies | A roof part could not be hit or spared in flat physics |

### Kept for the final balance pass

- Owner, after M2: enemy parts break too easily, and the Gladiator is too strong. Neither has been changed in M3.
- Scripted Gladiator and Juggernaut drivers win fewer trials than in M2. For the Gladiator, about half comes from enemy mines,
  which the drivers never steer around, and the rest from stock gear now filling a socket.

### Checks

`npm ci`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run smoke` for a multi-touch run of the
production bundle in Chromium (needs Playwright). `npm run balance` and
`npm run balance:trial` print win rates and fight lengths for the scripted drivers.
`npm run build:phone` writes a single self-contained HTML file to `dist-phone/`.

The smoke run takes `duel`, `trial` or `garage` after an output folder to run one section.

Not checked: anything in M3 on a real phone, real-device frame rate, Safari and Firefox.

### Open questions for the playtest

- Does the second weapon button sit well under the thumb, or do you hit boost by mistake?
- Which build made you drive differently? Which part felt pointless?
- Can you read why a part is refused, and fix it without help?
- Do you notice enemy mines in time?
- Do you change your attack angle to spare a part you want?

### Known limits

Closing or reloading the page loses the trial and your garage builds (saving is M4). Scrap is only a score until there is a shop.
Your own parts cannot be broken.
There is no sound or vibration.

## Code map

| Folder | Role |
| --- | --- |
| `src/config` | Every gameplay number |
| `src/sim` | Fixed 60 Hz duel, physics, damage rules, AI. No DOM or rendering |
| `src/run` | Trial progress, rewards, garage rules and undo. Plain data |
| `src/input` | Touch ownership, keyboard and mouse, turned into one command |
| `src/render` | Three.js scene, generated models, camera, effects |
| `src/ui` | HUD, menus, salvage, garage, results |
| `src/app` | Fixed-step loop and settings |
