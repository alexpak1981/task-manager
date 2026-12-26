# +1 City Smash

A browser game where every hit makes your kaiju bigger. You start smaller than a parked car and end up taller than the skyline.

## Run it

```sh
cd city-smash
python3 -m http.server 8000
```

Open <http://localhost:8000>. The game needs a web server and WebGL 2. It has no build step.

## Controls

| Action | Keyboard and mouse | Touch |
| --- | --- | --- |
| Move | WASD or arrow keys | Left stick |
| Look | Drag | Drag on the right side |
| Smash | Space or click | Smash (also automatic near targets) |
| Stomp | Q | Stomp |
| Breath, when the meter is full | E | Breath |
| Buy an upgrade | 1 to 5 | Upgrades |
| Auto smash | F | Always on |
| Pause | Esc or P | II |

## Rebuild the models

`blender/build_assets.py` models every asset, bakes ambient occlusion, fractures the buildings, rigs both characters, and writes `assets/models.glb` and `blender/city_smash.blend`.

```sh
pip install bpy
python blender/build_assets.py
```

The script also writes `assets/models-embedded.js`, a base64 copy that the game loads on hosts that refuse `.glb` files. Git ignores it.

If the size of `models.glb` changes, update `total` in `load()` in `js/main.js`. The loading bar uses it.

## Code layout

- `js/render.js`: renderer, city themes, sky, sea, ground, and the shared material
- `js/actor.js`: procedural animation for the Blender rigs
- `js/city.js`: city layout, damage, and collapse physics
- `js/fx.js`: particles, shockwaves, breath, coins, and popups
- `js/audio.js`: synthesized sound and music
- `js/main.js`: game state, input, combat, boss, and UI

Open `index.html#test` to expose the game state as `window.game`.

three.js 0.180.0 is in `lib/` under the MIT license.
