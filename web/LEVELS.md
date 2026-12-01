# Levels

Levels live in `src/levels/<key>.json`. Each file is plain text that the in-game editor, a person
with a text editor, and an AI tool can all change. The editor writes the file directly, and edits
made to the file show up in the running game right away.

## Format

```jsonc
{
  "name": "Forest 1",
  "tileSize": 20,
  "player": [4, 24],
  "enemies": [
    { "id": "guard-1", "kind": "purple", "at": [56, 24], "patrol": [54, 58] },
    { "id": "boss", "kind": "black", "at": [100, 17] }
  ],
  "trees": [
    { "at": [1, 24], "layer": "back", "scale": 0.9 },
    { "at": [50, 24], "layer": "gnaw", "scale": 1.3, "flip": true }
  ],
  "tiles": [
    "..........",
    "....##....",
    "##########"
  ]
}
```

- **`tiles`**: the level grid, one string per row, top to bottom. All rows must be the same width.
  - `.` is air.
  - `#` is earth. It gets grass where its top is open.
  - `=` is wooden planks.
  - `~` is water: the beaver swims in it, enemies stay out of it.
  - Earth and wood are solid.
- **Size:** the size of a level is the size of its grid. Level 1 is 116 × 30 tiles of 20 px, which
  is 2320 × 600 px. One screen shows about 54 × 30 tiles. The beaver is about 2.5 tiles wide and
  5 tiles tall, and a full jump reaches about 7 tiles up.
- **Cells:** `[column, row]` counts from the top left, starting at 0. An entity's cell is the one it
  stands in, so its feet are on the bottom edge of that cell. Usually that is the air cell directly
  above a solid tile.
- **`player`**: where the beaver starts.
- **`enemies`**:
  - `id`: lowercase letters, digits and dashes, unique in the level.
  - `kind`: `purple` or `black`.
  - `patrol`: optional, `[fromColumn, toColumn]`. Without it, the enemy walks the whole stretch of
    ground it stands on.
- **`trees`**: decoration.
  - `layer`: `back` trees are dimmed and stand behind everything; `gnaw` trees keep
    their full colours and can be gnawed for wood (hold R; 3 pieces, then a stump is left).
  - `scale`: optional, from 0.3 to 3, default 1.
  - `flip`: optional, true or false.
- **Pits:** falling out of the bottom of a level costs the beaver a heart and sends it back to the
  start. Enemies that fall out are gone.

Unknown keys, unknown tiles and rows of the wrong width are errors. Entities standing in the air,
or patrols that run into a wall or gap, are warnings. If a level file has errors while the game is
running, the game keeps the last good version and says so. A production build fails if any level
has errors.

## Editor (dev server only)

Run `npm run dev`, start the game, and press **E** in a level.

| Input | Action |
|---|---|
| 1–9 or toolbar | Pick a brush: Earth, Wood, Erase, Water, Player, Purple, Black, Tree, Gnaw tree |
| Left click / drag | Paint tiles or place things. Dragging an existing thing moves it; dragging a patrol end changes the patrol. |
| Right click / drag | Erase tiles, or delete a thing. On a patrol end, it resets the patrol to automatic. |
| Middle drag, mouse wheel, WASD / arrows | Scroll the view (hold Shift to scroll faster) |
| Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z | Undo, redo |
| G | Show or hide the grid (a stronger line every 10 tiles) |
| R | Reset the hovered enemy's patrol to automatic |
| F, Shift+F | Flip the hovered tree, or move it between the back and gnaw layers |
| + / − or toolbar | Make the level 5 columns wider or narrower (on the right). The toolbar also changes height (rows are added at the top). |
| E, or P | Play from the start, or play from the cell under the cursor |

Every change is saved to the JSON file automatically, in the canonical layout. If the file changes
on disk while the editor is open, the editor loads that version, and the version it replaced can
still be undone.

## Command line

```bash
npm run levels check          # validate all levels (exit code 1 on errors)
npm run levels map level1     # print the grid with column/row numbers and the entities
npm run levels format         # rewrite files in the canonical layout
npm run levels render         # schematic PNGs in level-previews/ (needs ImageMagick)
```

`map` marks the entities on the grid:

| Mark | Meaning |
|---|---|
| `P` | the player start |
| `p` | a purple enemy |
| `b` | a black enemy |
| `-` | a patrol range |
| `t` | a back tree |
| `T` | a gnawable tree |

## Adding a level

1. Copy `level1.json` to `<key>.json`. Keys use lowercase letters, digits and dashes.
2. Register it in `src/levels/index.ts`: add it to `RAW`, and to the `hotKeys` and `accept` lists.
3. Nothing in the game chooses levels yet. Pass `{ levelKey: '<key>' }` when starting the `Game`
   scene.
