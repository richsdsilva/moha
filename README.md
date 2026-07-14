# 🏰 Fortress Royale

A browser-based top-down build-and-battle game — chop wood, throw up walls for cover, loot better guns, survive a shrinking storm, and take out the bots.

Original game inspired by the build-and-shoot battle royale genre — no third-party assets or trademarked content used.

## Play it

Just open `index.html` in any modern browser. No build step, no dependencies — pure HTML/CSS/JS.

You can also enable **GitHub Pages** for this repo (Settings → Pages → Deploy from branch `main` / root) to get a shareable link you can open on your phone.

## Controls

| Action | Key |
|---|---|
| Move | `WASD` |
| Aim / Shoot | Mouse (hold click) |
| Build wall (10 wood) | `E` |
| Quick 4-wall fort (40 wood) | `Q` |
| Switch weapon | `1` / `2` / `3` |
| Gather wood | Walk near a tree |

Touch controls (joystick + aim drag + wall/fort buttons) are built in for mobile too.

## Files

- `index.html` — page structure
- `style.css` — all styling (HUD, menus, mobile controls)
- `script.js` — game logic (movement, shooting, building, bots, storm)

## How it works

- 6 bots roam the arena and engage you when they have line of sight to shoot
- A shrinking "storm" zone deals damage to anyone caught outside it, forcing the fight into a smaller area over time
- Walls block bullets and movement — including your own — so use them for cover
- Last one standing (you or a bot) wins the round
