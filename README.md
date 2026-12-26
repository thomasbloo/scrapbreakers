# Scrapbreakers

Build a combat robot from the wrecks of its opponents. Drive it yourself. Fight until it breaks.
The full design is in [CLAUDE.md](CLAUDE.md).

## Current milestone: M8, three chapters

The owner picked these seven from a list of suggestions.

1. **Weapon upgrades.** Service stops improve your rig's own weapon twice, and it looks different each time.
2. **Two paths each.** The second improvement is a choice that changes how you drive.
3. **Toughen it.** The same tile makes that weapon harder to break.
4. **Three chapters.** Scrapyard, Foundry, Harbour: six fights each, with their own places, opponents and boss. Your car carries over.
5. **Two new bosses.** The Crane drops wrecks and a magnet. The Road Train loses its trailers one by one.
6. **The Champion.** The last boss is built like your rig and wears the parts that did the most damage on this run.
7. **Frozen harbour.** Ice you slide on, and containers swinging across.

Also fixed: in one run out of eight, one of the two roads at fight 2 had no arena, and the choice screen broke. That bug was in the published M7.

M1 and M2 were approved after phone playtests. M3, M5 and M6 were merged on the owner's word. The owner played M4 on a phone and found it too easy, and played M7 on a phone from the live site. The fixes that followed are published. **M8 has not been played on a phone.**

A run saves itself at every step and carries on after closing the page. Runs saved before M8 still load, and one past fight 6 carries on in the Foundry.

| Rig | First improvement, 30 scrap | Then one of these, 50 scrap |
| --- | --- | --- |
| Gladiator | Cuts do a fifth more damage | Long blade: reaches 0.9 m further. Double swing: cuts again on the way back |
| Juggernaut | Spikes do a fifth more damage | Battering ram: throws them twice as far, and walls hurt them more. Drill tips: bites through noses too |
| Gunner | Shots do a fifth more damage | Scattershot: five pellets, short range. Piercing bolt: goes through shields, plates and robots |
| Magpie | Mines do a fifth more damage | Cluster rack: two mines per boost. Shock mines: whoever hits one stands still for a second |

Toughening costs 25 scrap and makes the weapon last 1.8 times as long.

### How a run works

| Fight | The Scrapyard | The Foundry | The Harbour |
| --- | --- | --- | --- |
| 1 | Rammer | Torch with a drone, or the Mauler | Sidewinder and Marksman on the ice, or the Mauler with a drone |
| 2 | Two of Sidewinder, Marksman and Torch | A machine with a drone, or a fight with a clock | A three-way, or a fight with a clock |
| 3 | Two drones, or an elite | A three-way, or the Mauler with a Welder | The Road Train |
| 4 | Bruiser in the spiked pit, or a fight with a clock | Bruiser and Rammer in the pit, or the Bulwark | Bruiser and Torch in the pit, or Mauler and Marksman |
| 5 | A three-way, or an elite | Three drones, or the Bulwark with a partner | Three at once, or two heavy machines |
| 6 | The Harvester or the Cyclone | The Crane | The Champion |

- Service stops come after fights 2, 4 and 6 of each chapter. After each chapter boss you bank the run or drive on.
- After the Champion it never ends: mixed groups of up to three, a boss every fifth fight and a stop every third.
- Beating the first boss opens the next level and the Magpie, as before.
- A rival from your last run stands in for the elite at fight 3, or for the first boss if it was one. The later bosses take no part and hold no grudge.
- One hull for the whole run, with 15% back after a win, or half that from level 2. A defeat or a draw ends it, and gear and scrap are gone.
- You start with 10 scrap. A win pays 20, an elite 35, the boss 50. You also take one surviving part, or 12 scrap.
- Outlined parts have 75 durability, the bosses' side machinery 70 to 80. A hit on one takes the full amount and passes half to the hull.
- Elites and bosses also give one of three modifiers, kept for the run. As long as you lack one that works with your build, one is offered.
- The shop sells three parts, one set of wheels or engine and one modifier, repairs a quarter of the hull for 15, and restocks for 5, then 10, then 15.
- Best run: most wins, then the higher level, then most elites, then the shortest fighting time.
- A fight cut short starts again from its beginning. Rewards and shop shelves stay the same after a reload.

### Levels

Each level keeps every rule before it. No level shortens a warning.

| Level | New rule |
| --- | --- |
| 1 | The normal game |
| 2 | Wins patch up only half as much hull |
| 3 | Lone opponents carry one more part, which you can take |
| 4 | Teams attack two at a time from the start |
| 5 | Bosses bring a drone. The Road Train is already three machines |
| 6 | The ring starts closing 20 seconds sooner |

### The later bosses

| Boss | What it does | What to do |
| --- | --- | --- |
| Crane | Drops wrecks on red circles, 1.15 s after marking them: where you are, then where you are going. A blue circle is its magnet, which holds you while a wreck comes down on it | Keep turning, and save a boost for the magnet. Stay close and it swings its counterweight, with a warning. Break its hoist to stop the magnet, its winch to slow the wrecks |
| Road Train | Charges with two trailers behind it. One shoots, one leaves mines | Two trailers stop 60% of the damage to the cab, one stops 35%. Each one lost makes it faster. Wreck the cab and it is all over |
| Champion | Your weapons, each after a warning, and charges in between | It has at most two weapons with a button and four parts. Break them like any other |

### Rivals

- The robot that ended your run takes up to two of your parts that fit on it, and wears them in your colours. A boss takes one.
- It stops to warn you, then uses your weapon once. Hit it hard during the warning and it gives up.
- Avoid it and it is still there next run. A new defeat replaces it.
- Beat it and it returns once more, without your parts, at fight 5 or in the boss's place. It rushes you if a gun beat it, covers itself if something close did, and stops charging early if a wall did. After that the feud is over.

### Characters

| Character | How it drives |
| --- | --- |
| Hothead | Short pauses, poor aim, overruns after a miss and stalls longer |
| Patient | Waits up to 2.2 seconds for you to spend your boost |
| Careful | Backs off nose first when hit, and often hesitates |
| Show-off | Stops for a second to celebrate a good hit |

Fight 1, bosses, Couriers and Welders have none. The numbers are in `src/config/tempers.ts`.

### Fights with a clock

- **Hold out:** still driving after 45 seconds is a win. Only what you wrecked can be taken.
- **Courier:** it runs with a dear part on its tail. Wreck it from the front or side to get that part whole. If it gets away you drive on with no win, no pay and no part.

### Hazards

| Arena | What it does | Turn it on them |
| --- | --- | --- |
| Scrapyard | Open floor | |
| Container yard | Solid blocks stop shots and charges | Bait a charge into one |
| Fuel depot | A hit barrel hisses for 1.3 seconds, then explodes. The red circle fills as it burns | Shoot one beside them |
| Foundry | Presses slam down. A belt drags toward them | Shove or lure them under |
| Furnace hall | Floor vents burn on a rhythm | Cross just after they go out |
| Refinery | Oil gives no grip. Fire or a blast lights it, and it burns 3 seconds | Light it under them |
| Sawmill | Two saws run back and forth along slots in the floor | Hold or shove them across a slot |
| Switchyard | Six floor switches drop a press or light the oil. Anyone can drive over them | Cross a switch, then the press, with someone behind you |
| Spiked pit | Small ring, and its walls hurt far more | Knock them into the wall |
| Frozen harbour | Ice gives no grip. Two containers swing along marked lanes and throw what they hit | Shove or lure them into a lane |
| Grand arena | Spiked walls all round, and four floor vents | Knock them into the wall |

Every hazard warns before it hurts, and hurts everyone alike.

### Several opponents

- A team attacks one at a time. From fight 10, two may attack at once.
- In a three-way they also fight each other.
- A Welder never fights alone. It repairs its partner until you hit it or break its arm.
- Each machine in a group has 65% of its usual health and one breakable part.
- **Single fight** in the menu has every opponent, three groups, a three-way, all five bosses, the Courier and all eleven arenas, without playing a run.

### Garage rules

- Sockets: front, left, right, roof, rear, wheels, engine. One part each. Up to three spares in storage.
- Fitting over a part sends the old one to storage. If storage is full, the swap is refused. Nothing vanishes silently.
- A broken part leaves its socket and waits to be mended. With no weapon left that has a button, your ram bites like spikes and costs you little.
- Each part uses power, and a rig has 8, or 11 with a generator. A build over budget is refused and names a part to take off.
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
| Flame jet | Front, sides | 2 | 3 | Button, held. Burns whatever is close, through plates and shields, until it overheats |
| Flail | Rear | 3 | 2 | Button. Hits everything around you for a second |
| Repair arm | Roof, rear | 2 | 2 | After 4 s unhurt it mends the hull, up to 24 a fight |
| Grip tyres | Wheels | 1 | 0 | Stops short, corners tight, ignores oil. Slightly slower |
| Drift tyres | Wheels | 0 | 0 | Faster, but it slides |
| Tracks | Wheels | 4 | 0 | Shoves and magnets barely move you, and oil is no trouble |
| Generator | Engine | 2 | 0 | 3 more power |
| Turbo | Engine | 1 | 0 | Boost ready a third sooner, slower to pull away |
| Tug motor | Engine | 2 | 0 | Full speed in half the time, harder rams |

| Modifier | Needs | Effect |
| --- | --- | --- |
| Sticky fuel | Flame jet | What you burn keeps burning and passes the fire on once |
| Heavy swing | Flail | Up to double damage the faster you drive |
| Field weld | Repair arm | Puts the first part you lose back on, once a fight |
| Reverse polarity | Magnet | The end of a pull throws everything close away from you |
| Backstab | Nothing | A hit from behind halves that weapon's wait |

The other five are the brief's.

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
| Enemy HP in a run | Rammer 180, Sidewinder 155, Mauler 265 | Many fights share one hull |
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
| Roof parts | Never on enemies, until the M8 bosses | A roof part could not be hit or spared in flat physics |

M4 decisions the brief left open, in `src/config/run.ts`, `arenas.ts` and `mods.ts`:

| Choice | Value | Why |
| --- | --- | --- |
| Random spare at the start | Removed | The shop now sells the parts enemies never carry |
| Harvester's motors | Salvage as a magnet | They are what does the pulling |
| Bulwark | A piston machine with a shielded nose that turns slowly | The brief gives it a piston but no attack pattern |
| Modifiers | The brief's five, one per build | Each needs its part, except the flywheel and the clamp |
| Endless health | Climbs 6% a fight from fight 13 | Harder groups come first |

### The M5 balance pass

Changed after the owner's notes: parts break too easily, the Gladiator is too strong, M4 is too easy.

| Value | Before | Now | Why |
| --- | ---: | ---: | --- |
| Part durability | 30 | 75 | Owner: parts broke too easily |
| Boss machinery | 45 | 70 | Same |
| Blade damage | 26 | 25 | Tougher parts already cost the blade most, so this is small |
| Juggernaut nose | no armour | 25% less damage | Its "reinforced hull" did nothing in a fight |
| Juggernaut spikes on side or rear | 1¼ | 1.7 | It could not beat a boss |
| Boss nose against bullets | nothing | stops 60% | The Gunner beat bosses by driving backwards |
| Bosses kept beyond 5.5 m for 1.6 s | waited | charge, with the usual warning | Same |
| Harvester's pull | same for all | weaker on heavy builds | Weight should be worth something there |
| Two attackers at once | from fight 13 | from fight 10 | Too easy |

No warning before an attack was shortened.

Share of runs in which scripted drivers beat the boss, 14 to 18 runs each, so give or take 12 points:

| Rig | M4 | M5 |
| --- | --- | --- |
| Gladiator | 36 to 71% | 11 to 22% |
| Juggernaut | 14 to 21% | 22 to 39% |
| Gunner | 50 to 86% | 6 to 56% |

They fight worse than a person and never build with a plan, so treat these as a comparison, not a forecast.
They hold about 50 scrap at a stop, which buys one good part. Prices are unchanged.

### Balance in M8

Share of runs in which the practised scripted driver, who now buys upgrades, beats each chapter's boss at level 1. 30 runs each, so give or take 9 points:

| Rig | Scrapyard | Foundry | Harbour |
| --- | --- | --- | --- |
| Gladiator | 47% | 33% | 20% |
| Juggernaut | 43% | 13% | 3% |
| Gunner | 57% | 47% | 17% |
| Magpie | 30% | 30% | 20% |

Opponents gain 2.5% health a fight from fight 9, instead of 6% from fight 13, because an improved weapon hits harder. The first bosses got 5% more. No warning was shortened.

### Balance in M7

Share of runs in which the practised scripted drivers beat the boss at level 1, 20 to 24 runs each, so give or take 10 points:

| Rig | M6 | M7 |
| --- | --- | --- |
| Gladiator | 30% | 25% |
| Juggernaut | 5 to 15% | 15 to 20% |
| Gunner | 40% | 45% |
| Magpie | 15% | 21 to 25% |

The opponents' new behaviour left these about where they were, as intended. The Magpie went from 110 to 120 health because sliding into walls cost it.

### After the M7 playtest

| The owner said | What was wrong | Now |
| --- | --- | --- |
| Ramming hurts me, so I cannot win once my main weapon is gone | A perfect hit on a side cost 25 health | 5 at most with spikes or without a main weapon, about 11 otherwise. Nose to nose still hurts |
| The boss gets stuck between the containers | The gap was narrower than the Harvester. It was wedged 32% of the time | Containers further apart, and every opponent finds its way round them and backs off a corner. 0% |
| The Magpie responds better than the others | Its boost came back in 1.6 s against 2.4, and it sped up and turned faster | Gladiator turns round as fast as the Magpie, Juggernaut is 0.2 s quicker than it was, boosts take 1.9 to 2.1 s |
| I cannot get away from barrels | The fuse was 0.55 s. No car could make it | 1.3 s, a weaker rim, and bumping the drum is no longer a wall crash |

These made runs about twice as easy, so opponents in a run got 5 to 10% more health and the bosses 22%.
Practised scripted drivers now beat the boss in 25 to 50% of runs with any rig (20 runs each, give or take 11 points).

### Checks

`npm ci`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run smoke` for a multi-touch run of the
production bundle in Chromium (needs Playwright). `npm run balance` and
`npm run balance:run -- <rig>` print win rates and fight lengths for the scripted drivers.
`npm run build:phone` writes a single self-contained HTML file to `dist-phone/`.

The smoke run takes `duel`, `garage`, `run`, `road`, `chapters` or `crowd` after an output folder to run one section.

Not checked: anything in M8 on a real phone, how the sounds sound and the vibration feels, real-device frame rate, Safari and Firefox.

### Open questions for the playtest

- Does an improved weapon feel like a new way to drive, or only a bigger number?
- Which path did you pick, and would you take the other one next time?
- Did you reach the Foundry? The Harbour? Which fight stopped you?
- Could you see where the Crane's wrecks would land, and get out of the magnet?
- Did you take the trailers off first, or go for the cab?
- Did you recognise your own weapons on the Champion?
- Is the ice fun or only annoying?
- Do the rigs feel different in the thumb? Is the sliding fun or does it get in the way?
- Is the engine sound welcome after ten minutes?
- Did you notice an opponent's character without reading its label?
- Did one guess your dodge, and did you manage to fool it?
- Did teams feel cleverer, or only more crowded?
- Did losing a part make you protect a side, or was it only annoying?
- Did a rival make you want another run?
- Did you take the fight with a clock, and was the Courier catchable?
- Did you use the floor switches on purpose?
- Is a run now hard but fair? Which fight ended it, and could you say why?
- Do enemy parts last long enough that sparing or breaking one is a choice?
- Are the sounds clear over the phone's speaker, and is the vibration welcome or annoying?
- Is the Cyclone readable, and did you lead it into something solid?
- Did the flame jet or the flail change how you drive?
- Is the Gladiator now too weak?
- Does the second weapon button sit well under the thumb, or do you hit boost by mistake?

### Known limits

Saves live in one browser on one device. If the browser blocks saving, the menu says so and a run lasts until the page closes.
Builds made in the free garage are not saved.
Hold out only comes up on a run, not in the single fight menu. There is no music. iPhones do not let a web page vibrate.

## The live game

Every push to `main` type-checks, tests, builds and publishes the game to https://thomasbloo.github.io/scrapbreakers/ through `.github/workflows/deploy.yml`. If a check fails, the last good version stays up.

- **Once, before the first run:** repository Settings, Pages, Source: **GitHub Actions**.
- **By hand:** Actions, Deploy to GitHub Pages, Run workflow.
- `vite.config.ts` takes the base path from the repository name that Actions provides. Local builds use relative paths, and so does the phone file.
- It installs from Chrome as an app that opens full screen and sideways (`public/manifest.webmanifest`). It still needs a connection to start.
- Saves belong to the address, so a run from the downloaded file does not carry over.

## Code map

| Folder | Role |
| --- | --- |
| `src/config` | Every gameplay number |
| `src/sim` | Fixed 60 Hz duel, physics, damage rules, AI. No DOM or rendering |
| `src/run` | The road, rewards, shop, saving, garage rules and undo. Plain data |
| `src/input` | Touch ownership, keyboard and mouse, turned into one command |
| `src/render` | Three.js scene, generated models, camera, effects |
| `src/ui` | HUD, menus, salvage, shop, garage, results |
| `src/audio` | Synthesised sounds, and which event plays which |
| `src/app` | Fixed-step loop and settings |
