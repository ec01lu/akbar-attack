# Akbar Attack: Iranian Invasion

A browser-based, single-player tactical FPS. Three operations, five primaries, two sidearms,
survival crafting and a scoped sniper — all running on Three.js + TypeScript + Vite with no
downloaded assets. Terrain, props, characters, textures and audio are generated at runtime.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5173. Production build: `npm run build && npm run preview`.

## Hosting

- **GitHub Pages** — <https://ec01lu.github.io/akbar-attack/>

## Deploy

**NEW OPERATION** opens the deployment screen:

| Operation | Mode | Description |
| --- | --- | --- |
| **Kilo Valley** | Survival campaign | Start with an M9, a hatchet and a pickaxe, scavenge better guns, build a camp, survive the siege, raid Outpost Kilo for the fuel cell, then hold the relay for 150 seconds. |
| **Night Raid** | Assault | A full combat loadout, a moonless night, and a dug-in garrison. Capture the checkpoint, Outpost Kilo and the village depot to bleed enemy reinforcements, or clear the garrison. |
| **Last Stand** | Defense | Hold the relay against five escalating waves. |

### Survival progression (Kilo Valley)

- You begin with the **M9**, a hatchet and a pickaxe. The primary slot stays empty until you find a weapon.
- Weapons come from **enemy drops** (marksmen carry snipers/DMRs, heavies carry shotguns/DMRs),
  **loot caches** (shotgun → rifle → SMG → DMR → sniper) and the village stash (revolver).
- Placing a sleeping bag and campfire triggers a **siege** on your camp. Beating it opens the raid.
- Taking the fuel cell triggers a **garrison counterattack**; carrying it to the relay spawns
  **hunter kill teams**.
- A **threat level** scales enemy HP, damage, accuracy and fire rate as the operation advances.

Loadout (primary / secondary):

- **Primaries:** M4A1 (assault rifle), M40A5 (bolt-action sniper, 3–12× scope), MP5SD (SMG),
  M870 (pump shotgun), SCAR-H (battle rifle / DMR).
- **Secondaries:** M9 (sidearm), .44 Magnum (heavy revolver).

## Controls

| Key | Action |
| --- | --- |
| `W A S D` | Move |
| `Shift` | Sprint / hold breath while scoped |
| `Space` | Jump — hold to auto-hop on every landing |
| `Ctrl` | Crouch / slide |
| `LMB` | Shoot / swing / place building |
| `RMB` | Aim down sights |
| `R` | Reload |
| `1` | Melee tool (hatchet / pickaxe, `X` swaps) |
| `2` | Secondary |
| `3` | Primary |
| Wheel | Switch weapon; zoom while scoped |
| `Z` | Cycle sniper zero 100–500 m |
| `Q` | Laser rangefinder |
| `E` | Interact / loot / drink / install / enter-exit vehicle |
| `4` / `5` | Quick heal / eat-drink |
| `Tab` | Inventory |
| `C` | Crafting |
| `B` | Build menu (`1`–`8` select, `LMB` place) |
| `F` | Weapon light |
| `G` / `H` | Squad: follow me / hold position |
| `Esc` | Pause / release mouse |

## What is in the build

- **Procedural valley** — 2.4 km² heightfield, mountains, dry wash, mesas, outpost, village,
  checkpoint, ridge battery, dynamic sky, dusk and night lighting.
- **Combat** — hitscan rifles/SMG/shotgun/revolver, projectile sniper with travel, drop,
  wind drift and zeroing; headshots, falloff, recoil, spread, muzzle flash, tracers, shell
  casings, hitmarkers and kill feed. Near misses suppress: incoming fire sways your aim,
  and your fire cuts the accuracy of hostiles it passes close to. Detailed procedural weapon models with aligned
  iron sights, red dots and magnified optics, plus a stable low-FPS recoil spring.
- **Optics** — Warzone-style overlays for the red dot (large reflex housing, tinted glass,
  crisp 2 MOA dot) and the ACOG (4× magnified window, blurred surround, red chevron + BDC),
  plus the real variable-power sniper scope (3–12×), mil-dot reticle, breath control, zero
  and wind readout. Every sight is aligned with the camera axis.
- **Loadouts** — deployment screen with stat cards for every primary and secondary; weapons
  are swapped with `2` / `3` or the wheel, with per-weapon magazines and reserve ammo. The
  survival campaign starts with the M9 and unlocks weapons as they are found.
- **Vehicles** — patrol jeeps and cargo trucks parked around the valley. Walk up, press `E`,
  drive with `W A S D`, brake with `Space`, exit with `E`.
- **Three operations** — survival campaign, night assault and wave defense with distinct win
  conditions, end screens and saves.
- **Survival** — health, stamina, hunger, thirst, bandages/medkits, rations, water, sleeping
  bag respawn, campfire.
- **Gathering / crafting / building** — trees, boulders, ore, hemp and berries; workbench-gated
  recipes; foundations, walls, doorways, ceilings, barricades, campfires, sleeping bags and
  workbenches with ghost preview and colliders. Foundations snap to one 4 m grid and inherit
  their neighbour's height; walls, roofs and placeables snap to the foundation they sit on.
- **Squad** — two friendly bots deploy with you in the campaign and the night
  assault (not the Last Stand defense). They shadow you, spread out, engage
  hostiles with rifle bursts and obey `G` (follow) / `H` (hold). They cannot be
  downed yet.
- **Downed / revive** (Insurgency-style) — a lethal hit with your squad nearby
  drops you into a crawl with a 25 s bleed-out instead of killing you. The
  nearest bot runs over and revives you after 3 s, or hold `E` with a bandage
  to patch yourself up. One down per life; hits while down shorten the clock.
- **Enemy AI** — patrol, hearing/sight detection, combat approach, strafing, marksman glints,
  suppression-style misses, death drops, distance LOD. Corpses fall flat, fade out and are
  removed, leaving only the loot bag. Headshots pop the head (blood burst, neck stump) and
  award 200 bonus points.
- **Presentation** — HUD, compass, mission tracker, inventory, crafting, build dock, deployment
  screen, pause/end screens, procedural WebAudio, screen grade and adaptive quality.
- **Performance** — merged static world meshes, instanced props, enemy LOD, cached shadow maps,
  adaptive resolution and automatic quality tiers (bloom/grade/shadows).
- **Save / load** — localStorage save includes operation, loadout, magazines, mission stage,
  buildings, harvested nodes and player state.

## Code map

```
src/
  core/        math, noise, input, collision, audio
  world/       heightfield, terrain, sky, outpost/level, resources, operations, capture
  entities/    player controller, weapons, viewmodel, enemy AI, squad, drivable vehicles
  building/    structure definitions, meshes, placement
  items/       item registry, recipes, inventory, icons
  fx/          effects and particles
  ui/          HUD, deployment, inventory, crafting, menus, optic overlays
  game.ts      orchestration, combat, missions, save/load
scripts/       Playwright smoke tests, autoplay runs and screenshots
```

## Known limits

- Single player only; no networking.
- AI uses steering plus obstacle push-out rather than a navmesh.
- Structures have health but there is no base-damage path yet.
- Save data lives in localStorage (per browser).
- Audio is synthesised; there is no music.
