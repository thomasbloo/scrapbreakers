# SCRAPBREAKERS
## Game design document and development brief • v0.1

**Owner:** Thomas · **Platform:** Android browser first, desktop browser second · **First milestone:** M1, playable duel

Build a combat robot from the wrecks of its opponents. Drive it yourself. Fight until it breaks.

**For Claude Code** — Read the requested milestone and the relevant rules below. If asked to start, implement M1 only. Work on a feature branch, keep the default branch playable and stop for a real phone playtest after each milestone. This document contains the long-term design, not a single implementation request. Preserve this file. Keep a short record of the current milestone, checks and open questions in README.md. The owner is working from Android without a desktop, so deliver browser builds and short, plain-English handoffs. Never assume a phone test passed from a desktop simulation.

## 1 • The experience

A battered four-wheel rammer is lining you up. Its right-hand saw would fit your empty left mount. A head-on collision could break the saw, so you bait the charge, boost sideways and slash its exposed rear. It hits the wall. You finish the chassis, claim the saw and mount it on your left. In the next fight you deliberately circle counterclockwise to keep the blade on the inside of the turn.

That change in driving style is the main design test. If a new weapon changes only the damage number, it needs another pass.

- **Skill.** Approach angle, throttle, aim and timing decide a duel. The player always drives.
- **Improvisation.** Show enemy equipment before engagement. A dangerous opponent may carry the missing part of your build.
- **Momentum.** Let players go directly from a knockout to salvage to the next start line. Keep replays, camera sweeps and damage summaries skippable.
- **Escalation.** Early fights teach one interaction. Later fights combine events such as boost, impact, knockback, wall hit, discharge and reset.
- **Readability.** The player should be able to explain a loss. Show the damaging weapon, direction and final hit. Avoid hidden critical hits in the prototype.

All values in this brief are tuning proposals. Use metres, seconds, degrees and HP consistently. The title is provisional.

## 2 • First playable build — M1

**Question:** Is a rematch appealing before there is any reward?

Deliver a complete, restartable 1v1 in a single industrial arena. A lightweight start screen offers three loadouts, a prominent Fight button and a one-line control hint that changes with selection. Start with Gladiator selected. Show a short countdown after both robots are ready. Each duel starts at full health with charged abilities. A result overlay shows the winner, elapsed time, best impact and hits by weapon. Offer instant Rematch and Change rig. No login, shop, campaign, inventory, external assets, multiplayer, music or backend.

| Rig | HP | Mass units | Max speed | Turn speed | Signature |
| --- | ---: | ---: | ---: | ---: | --- |
| Gladiator | 110 | 10 | 10 m/s | 260°/s | Manual sweeping blade |
| Juggernaut | 160 | 16 | 8 m/s | 205°/s | Front spikes and reinforced hull |
| Gunner | 85 | 8 | 11 m/s | 285°/s | Aimable roof cannon |

All three have boost. Juggernaut's extra HP includes its armor. Give it a manual handbrake that sharply slows forward travel and doubles turn speed while held, so it can line up another charge. Use a single readable enemy, the Rammer, for direct comparisons.

### Driving and camera

- Use a 30 × 22 m flat arena with rounded or chamfered corners, solid low walls and contrasting floor stripes. Spawn at x = −7 and +7, z = 0, facing each other. Typical hull footprint 1.8 × 2.4 m. Place no obstacles in M1.
- Use real 3D meshes, lights, depth and perspective. Keep physics upright on the XZ plane. Fix camera yaw, looking down around 55° below horizontal. Follow the player smoothly with slight velocity look-ahead. Bias toward the enemy when close. Clamp near boundaries, fade obstructing walls and provide a directional edge arrow for offscreen threats. Keep the player large enough to see the front.
- Drag the left stick in the desired screen direction. Project into world space. Steer along the shortest angular path, accelerate with stick magnitude and limit turn speed. A full reversal turns the nose before applying full power. Allow turning from rest. Do not require manual camera control.
- Initial tuning: reach cruise in 0.65 s, coast to rest in 0.45 s. Use a 12% stick dead zone, damp sideways drift and preserve knockback briefly. Let the player regain steering after an impact. Holding into a wall must never trap the vehicle indefinitely.
- Boost lunges along the current nose at 1.8× cruise for 0.24 s with a 2.4 s cooldown. Show a short exhaust trail. It grants no invulnerability. A missed charge should expose the flank.

### Touch contract

Landscape first. Respect cutouts and browser bars using safe-area insets and dynamic viewport sizing. Keep essential UI within the usable screen at 640 × 360 CSS pixels and above. In portrait show a rotate prompt with paused simulation. Do not depend on orientation lock or fullscreen permission.

| Input | Result |
| --- | --- |
| Left half drag | Floating movement stick with a visible base, clamped within reach |
| Right large button | Slash, handbrake or gun, depending on rig |
| Right smaller button | Boost, usable while steering |
| Gun tap | One shot at nearest eligible enemy within range and line of sight |
| Gun hold and drag | Aim independently of hull, show projected direction and fire repeatedly after a short hold |
| Pause | Freeze simulation and clear touches. Require explicit Resume |
| Desktop | WASD or arrows, Space boost, mouse aim and primary action, Escape pause |

Track each pointer ID independently. Capture pointers, handle cancellation, lost capture, blur, hidden tabs and rotation. Disable scrolling and zoom gestures on the gameplay surface. A lifted thumb must never release the other control. Start with 76 px primary and 60 px boost targets, at least 12 px apart. Show cooldown arcs, ready icons and clear disabled states. Give automatic weapons a passive indicator. Cap the later game at two manual weapons plus boost.

### Combat contract

| Attack | Starting rule | Feedback |
| --- | --- | --- |
| Blade | 0.10 s wind-up, 0.22 s sweep through 160° in front, 3.2 m reach from centre, 26 damage, 1.25 s between starts | Visible arc follows the blade. Push sideways on contact |
| Spikes | Nose within 45° of target, closing speed over 3 m/s, add 8 + 0.8 × closing speed damage, capped at 24 extra | Sparks and strong shove. Glancing contact gives no spike bonus |
| Cannon | 9 damage, 0.32 s between shots, projectile speed 24 m/s, range 14 m, 8 shots then automatic 1.5 s reload | Bright tracer, recoil and visible ammo pips |
| Body check | Calculate from pre-impact speed and mass as below | Contact flash and brief dust burst |
| Wall crash | Above 7 m/s into wall, take 2 × (normal speed − 7), capped at 14 | Scuff and directional jolt |

For body checks use the positive relative closing speed along the contact normal. Below 3 m/s deal zero. Otherwise each hull takes round(clamp((speed − 3) × 1.4 × opposing mass / own mass, 0, 25)). Bonuses apply after base damage. Only a new impact counts. Require separation and a 0.35 s pair cooldown before another hit. Apply an equivalent wall cooldown. Use swept projectile tests and one hit per target per swing. Show the actual contact point. Never apply damage every render frame. Resolve simultaneous destruction as a draw.

The Rammer has 100 HP, mass 11, cruise 7 m/s and front spikes. Approach, line up at about 7 m, telegraph for 0.65 s with floor chevrons, lock heading, charge at 14 m/s for up to 0.65 s, then recover for 1.1 s. Interrupt the charge on hard impact. Back away and pick a fresh angle when stuck or too close. No invisible aim correction after commitment. Tune until novices can recognize a dodge window and skilled players can bait a wall crash.

First chassis to zero loses. At 60 s warn of overtime, then shrink the safe area gradually toward centre, dealing 8 HP/s outside. End by 90 s using remaining HP percentage, with equal percentages a draw. Aim for 30–60 s in a typical first duel. Short skilled victories are welcome.

### Presentation

Give the player a saturated amber industrial paint job, an ivory nose stripe and dark rubber wheels. Use a distinct enemy silhouette, red hazard chevrons and an enemy marker. Model armor plates, wheel hubs, exhausts and mounting brackets from simple shared geometry. Make the blade, spikes and cannon unmistakable in motion. Keep the floor quiet. Use contact shadows, short hit flashes, sparks travelling along the collision normal, a brief knockout burst and optional light camera shake. Offer reduced motion. Show HP, cooldowns and enemy intent above cosmetic effects. Include a small optional diagnostics overlay with FPS, active touches, speed, last hit reason and build ID.

## 3 • The first meaningful reward — M2

Build a three-fight trial. Start with any M1 rig. Introduce a Sidewinder carrying a powered side saw, followed by a heavier Rammer. Equip the player's first intact salvage before the next fight. Run ends on defeat or the third victory. Preserve hull damage between bouts, restore 15% of maximum HP on victory and cap at maximum. Refill ammunition. Reset cooldowns.

**Salvage rules**

1. Show two targetable enemy components at most in this trial. Give each a visible hit region and 30 durability. A direct component hit takes the full hit and passes 50% to the hull. A chassis hit applies full hull damage. Each attack resolves once against its first valid surface.
2. At zero durability the part breaks off, stops working and becomes scrap. Make debris cosmetic. An intact part survives the knockout. Freeze the salvage state before the destruction animation.
3. Pick one surviving part or strip the wreck for 12 scrap. Always offer the scrap choice. If all parts break, offer a basic repair as an alternative. An installed salvage part starts the next match operational. M2 player weapons stay functional for the whole duel.
4. Preview placement, weight, energy, changed handling and controls before confirmation. Allow undo until the next fight. Show the new physical part immediately. Provide a one-tap recommendation for fast equipping.

**Design test:** Does the player intentionally change attack angle to preserve a desired weapon? If every player ignores part damage, first improve targeting feedback and reward clarity.

## 4 • Garage and equipment — M3

Use authored sockets on the chassis. Start with front, left, right, roof and rear. Internals and wheels arrive later. Mirror eligible side mounts and their collision volumes. A mount has one item. Keep the stock chassis drive and boost available. Store up to three spare parts. Let players sell or swap without losing the old part silently.

| Part | Mount | Mass | Power | Behaviour |
| --- | --- | ---: | ---: | --- |
| Spike rack | Front | 2 | 0 | Rewards direct impacts |
| Swing arm | Front or side | 3 | 2 | Manual sweep centred on mount direction |
| Rotary saw | Side | 2 | 2 | 4 damage every 0.20 s in contact |
| Burst cannon | Roof or side | 2 | 3 | M1 gun, side variant has a limited aiming arc |
| Shove piston | Front | 3 | 2 | Manual short-range launch, 2 s cooldown |
| Magnet | Roof | 2 | 3 | Pull nearby opponents for 0.6 s, 5 s cooldown |
| Mine rack | Rear | 2 | 2 | Drops a mine after a boost, arms after 0.5 s |
| Heavy plate | Any exterior | 3 | 0 | Reduces damage through that face by 35% |
| Arc coil | Roof | 2 | 3 | Every fourth contact hit emits a short electric arc |
| Afterburner | Rear | 1 | 2 | Extends boost by 0.12 s |

Prototype generator capacity is 8 power. Treat power as a fixed equipment budget. Refuse an over-budget installation and identify a part that could be removed. Avoid adding fuel, heat or battery drain until the controls are proven. M1 mass includes starter gear. In M3 subtract stock equipment to derive bare mass, then add installed masses. Scale cruise and turn rate by clamp(sqrt(stock mass / current mass), 0.75, 1.15). Show these values before equipping. Heavy machines hit harder but turn slower.

## 5 • Run structure and economy — M4

**First complete run:** six fights connected by a short route map. A free service stop follows fights 2 and 4. Fight 6 is a boss. After winning, bank the run record or keep fighting in endless mode. Score primarily by victories, then elite kills, then shortest total combat time. Death resets gear and currency. Keep best score, discovered parts and settings locally.

| Fight | Encounter | Decision |
| --- | --- | --- |
| 1 | Rammer | Learn dodge and salvage |
| 2 | Sidewinder or gunner | Choose the next weapon to hunt |
| 3 | Two light drones or one elite | Reliable income or rare part |
| 4 | Piston bruiser in a walled pit | Use environmental damage |
| 5 | Three-way free-for-all or armored elite | Exploit rival aggression or earn a module |
| 6 | The Harvester | Break its pull mechanism or dodge and punish |
| 7+ | Endless circuit | Shop every third win, champion every fifth |

At forks, show arena hazard, opponents, visible equipment and guaranteed payout. Keep route selection under two taps. After each knockout, resolve repair, salvage and payout once. Save at safe transitions including generated offers. Reloading should restore the same choices. An interrupted fight restarts from that fight's entry state without duplicating rewards.

Start at 10 scrap. Standard win pays 20, elite 35, boss 50. Shop stocks three parts and one modifier. Basic parts cost 25, advanced 45, rare 65. Repair 25% max HP for 15, reroll for 5 then 10 then 15 per visit. Sell for 40% of base price rounded down. First pass assumes the player can afford roughly one meaningful purchase at each early stop. Track repair dependence and idle currency. No real-money economy.

Endless difficulty increases by encounter composition, arena pressure and better enemy loadouts before HP scaling. Cap active opponents at three initially. Avoid scaling telegraph times below a readable dodge window. The long-term target of 20–35 minutes includes repeated circuits. Six fights alone may be substantially shorter.

## 6 • Synergies that change driving

Offer one of three modifiers after an elite or boss. Favor at least one immediately usable option. Show events and limits in tooltips. Give each effect a visible cue and record the triggering cause.

| Build | Components and trigger | Player behaviour |
| --- | --- | --- |
| Wrecking ball | Spikes + kinetic flywheel. A hard ram refunds 40% of boost cooldown. A wall knockout resets it | Line up a second charge through the wreck |
| Electric blender | Saw + arc coil + magnet. An arc jumps to one nearby robot and restores 2 HP once per second | Pull two enemies together and hold a side against them |
| Pinball | Piston + rebound plate. A launched enemy damages the next robot it hits. Wall impact refunds half of piston cooldown | Fight for an angle close to the wall |
| Pursuit trap | Mine rack + decoy. Boost leaves a short-lived target beacon on the mine | Invite pursuit and cut across the enemy's route |
| Salvager | Precision cannon + recovery clamp. Destroying a drive pod briefly stalls the target and preserves other loot | Pick shots instead of firing continuously |

Use tagged combat events with source, target, time, root hit ID and effect history. An effect cannot trigger itself again within one root chain. Cap chains at eight generations and log the cap in debug mode. Damage over time and passive saw ticks use fixed simulation intervals. Do not let visual particle counts govern damage.

## 7 • Enemies, bosses and arenas

- **Sidewinder** orbits to keep its saw facing the player. Its weapon-free flank is safe to approach.
- **Marksman** backs away to maintain distance. Show a targeting line before the shot. Leave its reload vulnerable.
- **Bulwark** shields its nose while slowly rotating. Bait a piston whiff, then get behind it.
- **Harvester** projects a striped intake cone for one second before pulling the player toward a crushing drum. Two exposed side motors power the intake. Breaking one narrows the cone, breaking both disables it. Below half health it alternates a telegraphed charge with a stalled recovery. A direct hull kill preserves surviving modules.

Start with the dry scrapyard. Add a foundry with clearly signalled presses and a conveyor floor only after basic driving feels good. Keep hazards visible before they deal damage. Defer ring-outs, flying machines, suspended wheels, freeform building, player accounts, multiplayer and asset generation until the core loop passes phone tests.

## 8 • Implementation and verification

Use TypeScript, Vite, Three.js and Rapier 3D with its browser-compatible initialization. Keep generated geometry local. Start with a dynamic rigid body per robot, compound hull colliders, locked roll/pitch and constrained height. Use swept queries or sensors for weapons. Keep vehicle control arcade-like. Avoid full wheel simulation and hinge chains. Use a fixed 60 Hz simulation, bounded catch-up after stalls and interpolated rendering. Sample contact speed before physics resolution. Clear accumulated time on resume.

Keep input, simulation, rendering, UI and run state separate. Both AI and player emit the same drive, aim, attack and boost commands. Keep rig and weapon tuning in data. Use a seeded generator for route and shop tests. Do not assume physics replays are identical across devices. Pool particles, share materials, cap device pixel ratio at 1.5 initially and offer a low quality mode. Target 60 FPS with a 30 FPS fallback. Measure on a real phone before promising performance.

**Repository contract**

- Include package.json, npm lockfile, strict type checking, a static Vite production build in dist and scripts for dev, test, typecheck and build. No secrets, paid APIs or external services required at runtime.
- Add a readable loading state and a visible error message if WebGL or physics initialization fails. Avoid a blank canvas. Display a build identifier so the phone owner can distinguish previews.
- Commit source and lockfile, excluding node_modules, dist, local credentials and generated test artifacts. Use a feature branch and provide a pull request or branch link. Never merge or publish on the owner's behalf without permission.
- Run npm ci, npm run typecheck, npm test and npm run build. Test the production bundle in a browser if available, including a landscape mobile viewport. Report skipped checks exactly. A local development URL is inaccessible from the owner's phone.
- Automated checks for M1 include cooldown invariance, no repeated collision damage during sustained contact, one hit per slash, no rear spike bonus, gun reload, simultaneous KO, pause, clean restart and multi-pointer release. Later add loadout accounting, salvage eligibility, one payout per encounter and save restoration.
- If an optional feature jeopardizes the requested playable milestone, prioritize the playable loop and list omissions. Do not silently substitute a flat mockup for the 3D arena.

## 9 • Android playtest sheet

Play three fights with each rig, then freely choose a tenth. Write down which rig you actually wanted to replay. Try all of the following before expanding scope.

- Hold steering while firing, then lift only the firing thumb. Reverse the order. Boost while turning. No stuck controls.
- Rotate during combat, switch apps, return and resume. No free damage, time jump or lost UI.
- Ram a wall at full speed, then hold against it. Check for one impact and a clean escape.
- Dodge the Rammer at the last moment. Confirm you could read why you succeeded or failed.
- Restart ten times. Watch for heat, slowdown, missing buttons, duplicate damage or a second game loop.
- Record phone model, browser, build ID, rig, FPS if visible, result, one satisfying moment and one confusing moment.

**Decision after M1:** If there is no urge to replay, adjust handling, camera, attack timing or enemy behaviour first. If victories are automatic, adjust commitment and recovery. If every rig wins by circling and holding fire, change ranges and attack windows. Do not try to solve dull combat by adding loot.

## 10 • Short commands for the owner

- **Build M1** — implement the playable duel and checks in this document. Stop after the first feature branch.
- **Tune M1** — use the owner's observations. Fix the single biggest problem, preserve working controls and explain what changed.
- **Build M2** — add the three-fight salvage trial after M1 approval.
- **Build M3** — add the socket garage and equipment budget.
- **Build M4** — implement route, shop, boss and endless continuation in reviewable increments.

End every handoff with the branch name, checks passed or skipped, three actions to try on Android and any limitations. Keep the owner out of the terminal.
