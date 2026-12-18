<div align="center">

# 🪂 DROP ZONE

**A 50-player 3D battle royale that runs in your phone's browser.**

Jump from the plane, loot a town, cross the river, outlast the zone. No app store, no install: start the server and open a link.

![Players](https://img.shields.io/badge/players-50-f2c12e?style=for-the-badge)
![Three.js](https://img.shields.io/badge/three.js-r187-000000?style=for-the-badge&logo=threedotjs)
![Node](https://img.shields.io/badge/node.js-server-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![iPhone](https://img.shields.io/badge/plays_on-iPhone-0a84ff?style=for-the-badge&logo=apple)

![A road bridge over the river](docs/bridge.jpg)

</div>

## ✨ Highlights

- **50 players a match.** Bring your friends; bots fill every empty spot, with three skill levels and their own personalities (some rush, some hide).
- **A new map every match.** An 8000 × 8000 world with a river and bridges, a city, towns and villages, a walled military base, farms, fields, hills and rock formations, generated from a seed in a few milliseconds.
- **Real battle-royale loop.** Plane drop and parachute, rarity-tiered guns, armor and attachments, a shrinking zone, airdrops, buggies, frags, smoke, and explosive barrels.
- **Things break.** Shoot out windows, wreck doors, blow holes in wooden sheds, flatten picket fences with a buggy.
- **Made for the phone.** Twin-stick touch controls with aim assist, haptics, a minimap and a full-screen map; add it to your home screen and it plays like an app. Mouse and keyboard work too.
- **Duo or free-for-all.** Team up with a friend (knock-downs and revives) or fight everyone.
- **Fast on a phone.** Interest-managed, compressed netcode at 30 ticks/s, client-side prediction, merged and instanced rendering, and adaptive quality.

<table>
<tr>
<td width="50%"><img src="docs/phone.jpg" alt="A fight in the city on a phone"><br><sub>A street fight in the city, phone controls</sub></td>
<td width="50%"><img src="docs/military-base.jpg" alt="The military base"><br><sub>The military base: hangars, containers, sandbags and the best loot</sub></td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/map.jpg" alt="The big map" width="75%"><br><sub>Every match is a new map: river, bridges, towns, a base and farms (snow biome)</sub></td>
</tr>
</table>

## 🚀 Run it

```sh
npm install
npm start
```

That's all you need. Docker isn't required to play: it's only for hosting online (see below).

The server prints an address like `http://192.168.1.20:3000`. Open that address in Safari on every phone. Phones must be on the same Wi-Fi as the computer running the server.

**Make it feel like an app:** in Safari, tap Share → **Add to Home Screen**. Opening it from the home-screen icon runs it fullscreen. Hold the phone sideways.

The first player to join is the host and picks the settings:
- **Players**: how many are in the match (50 by default, up to 60). Bots fill every spot that isn't a person, so with 2 of you and 50 players there are 48 bots.
- **Duo vs bots**: you two are a team (no friendly fire), and the last team standing wins.
- **Free-for-all**: everyone, including you two, is an enemy.
- **Bot skill**: Easy (slow to react, shoot in short bursts, miss a lot), Normal, or Hard (fast, accurate, and they lead moving targets).
- **Map**: Forest, Desert, Snow or Autumn, or Random to pick one each match. Every match also gets a freshly generated layout.

## 🗺️ The map

Every match is a new 8000 × 8000 map. Each one has:
- **A river** (sometimes with a tributary) crossed by road bridges. Shallow edges can be waded (slower); deep water means swimming: slow, and you can't shoot or throw. Buggies can't cross deep water, so use the bridges.
- **A city, two towns and four villages** of different sizes, with streets, shops, houses, barns, warehouses, ruins and picket-fenced gardens. Place names pop up as you enter.
- **A military base** behind a chain-link fence: hangars, barracks, watchtowers, shipping containers, sandbags and concrete barriers. Its loot is much better.
- **Countryside**: wheat and corn fields (corn hides you), farms with hay bales, forests, hills, rock formations, wrecked cars along the roads, and fences.

Open the big map with the 🗺️ button (M on a keyboard).

## 🎮 Controls

| Phone | Keyboard / mouse |
|---|---|
| Left thumb: move (also steers your parachute and the buggy) | WASD |
| Right thumb: aim (push far to shoot) | Mouse aim, click to shoot |
| FIRE buttons (right or left): hold to shoot; auto-aims at the nearest visible enemy if you are not aiming | Left click (hold for automatic) |
| JUMP (from the plane) | Space |
| HEAL (🩹 bandage +20, 💊 medkit +65) | H |
| RELOAD | R |
| 💣 frag grenade / 💨 smoke grenade (thrown where you aim) | G / T |
| 💬 quick chat | C, then 1–8 to pick a line |
| Tap the minimap: ping that spot for your partner | Z pings where the mouse points |
| Context buttons that appear when useful: TAKE (gun), OPEN/CLOSE (door), DRIVE/RIDE/GET OUT (buggy), REVIVE (downed partner) | E / F / V / X |
| Tap a weapon slot to switch | 1 / 2, Q or the mouse wheel |
| | Right click (hold): look further ahead |
| 🗺️ map button: big map (tap it to ping and close) | M: big map (click it to ping) · Tab: next player when spectating |
| | Enter: start the match (host) · F1 or ?: all controls |

On a computer the game switches to PC mode by itself: the touch-only FIRE buttons and stick hints are hidden, buttons show their keys, the mouse becomes a crosshair whose gap shows your spread, and the camera leans toward where you aim. Touching the screen switches back to phone mode.

Ammo, heals, armor, attachments and grenades are picked up automatically when you walk over them. Guns are picked up automatically if you have an empty slot.

## 🔫 Gameplay

- **The drop:** everyone starts in a plane flying across the map (dashed line on the minimap). Tap **JUMP** when you're over a good spot and steer your parachute down. If you wait too long, you're dropped at the edge.
- **Loot:** you start with a pistol. Buildings have the good stuff (the roof disappears when you walk inside). Guns come in rarities: Common (grey), Uncommon (green), Rare (blue) and Epic (purple). Higher rarity means more damage. Walking over the same gun in a better rarity upgrades it.
- **Gear:** vests (level 1 to 3) absorb damage, and helmets (level 1 to 3) reduce it. Attachments: 🔭 Scope (see farther, tighter aim), 🧲 Extended mag (+50% magazine), ✊ Grip (less recoil and less spread while moving).
- **Doors and windows:** open and close doors with the context button. Closed doors stop bullets. You can shoot through windows but not walk through them.
- **Knock-down and revive (Duo mode):** at 0 HP you're knocked down instead of dying and crawl slowly while bleeding out. Your partner holds still next to you for 4 seconds to revive you. If you're both down, it's over.
- **Buggies:** sixteen two-seat buggies spawn along the roads. Picket fences don't stop them. The first person in drives and the second rides (the passenger can shoot). Run enemies over, but buggies can be shot and will explode.
- **Grenades:** frags bounce and explode after about 2 seconds. Hide behind walls. Smoke makes a cloud that blocks sight for 15 seconds.
- **Destruction:** doors take damage from bullets and explosions and break after enough hits (about 7 pistol shots). Windows shatter when shot or caught in a blast, and you can then climb through them. About a third of buildings are wooden sheds: frags, barrels and exploding buggies blow holes in their walls, taking any door or window in that wall with them. Brick walls do not break.
- **Explosive barrels:** red barrels stand against buildings and out in the open. They block bullets. Shoot one (3 pistol hits) and it explodes a moment later, setting off barrels next to it. Kills from a barrel count for whoever set it off.
- **Airdrops:** three crates fall during the match (watch the announcements and the red marker). Walk onto one for Epic loot.
- **Zone:** stay inside the blue circle. The white dashed circle shows where it will shrink to next. Bushes hide you unless enemies are close.
- **Accuracy:** standing still is more accurate than running, and holding the trigger makes your spread grow. The aim cone shows your current spread. On touch screens, aim assist gently pulls your aim toward a visible enemy near your crosshair.
- **Sound:** gunshots and footsteps are panned left/right. Off-screen enemy shots, steps and explosions show as red/white/orange marks around the edge of a circle in the middle of your screen. Phones that support it give small vibrations on hits and explosions.
- **Looks and stats:** pick an outfit color, hat and backpack in the lobby (saved on your phone). After each match there's a recap (place, kills, damage, accuracy, distance, revives). Wins are tallied in the lobby and saved in `stats.json`.

## ⚡ Performance

The game is built to run smoothly on an iPhone with 50 players:
- **The server** only sends each phone the players, vehicles and shots near it, compresses everything it sends (about 8 KB/s per player), and ticks at a steady 30 per second. If a phone's connection falls behind, the server skips that phone's updates until it catches up, instead of piling them up (one-off events like loot pickups and kills are kept and delivered).
- **The renderer** keeps draw calls low: instanced trees, rocks and props in map chunks; each building merged into a few meshes; one shadow-only mesh per building; characters built from a handful of merged parts. Shadows only cover what's on screen.
- **Adaptive quality:** if a device can't keep up, the game first redraws shadows every other frame, then lowers the render resolution a notch at a time, and goes back up when there's headroom. Gameplay never changes, only sharpness.

## 🌍 Playing when you're not on the same Wi-Fi

**Quick option, a temporary tunnel.** This gives your computer's server a public `https://` address while it runs:

```sh
npx cloudflared tunnel --url http://localhost:3000
```

Open the URL it prints on every phone.

**Permanent option, hosting.** The repo includes a `Dockerfile`, so any host that runs Docker containers or Node apps works (Fly.io, Render, Railway and others). The server reads `PORT`. Set `STATS_FILE` to a path on a persistent disk or volume (the Dockerfile uses `/data/stats.json`) so the wins tally survives restarts. The host must support WebSockets, which all of those do. Note that anyone with the link can join your lobby.

Only if you have Docker installed (optional):

```sh
docker build -t drop-zone .
docker run -p 3000:3000 -v dropzone-data:/data drop-zone
```

## 🗂️ How it's built

The server is authoritative: it runs the physics, bullets, loot, zone and bot AI. Phones predict their own movement and smoothly interpolate everyone else. The map never goes over the network; server and phones build the same map from the same seed.


- `server.js`: the authoritative game server (30 ticks/s): physics, bullets, loot, zone, bot AI, and WebSockets.
- `public/shared.js`: code shared by server and client: map generation (seeded), collision, weapon stats.
- `public/art.js`: procedurally generated textures and sprites, plus the soldier, gun and item drawings.
- `public/game.js`: client: touch joysticks, client-side prediction, interpolation, HUD, minimap and sound.
- `public/world3d.js`: the 3D world (Three.js): terrain, rivers, buildings, props, characters, camera and adaptive quality.
- `public/vendor/`: Three.js.
- `tools/make-icons.js`: regenerates the home-screen icons.
- `Dockerfile`: container image for hosting online.
- `docs/`: screenshots for this README.
