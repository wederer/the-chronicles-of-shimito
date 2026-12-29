# Idea backlog: The Chronicles of Shimito

Effort: **S** = hours, **M** = about a day, **L** = several days.
★ = from the 2011 `Ideen.txt`.

## A. Beaver abilities (what makes it *this* game)
| ID | Idea | Effort |
|---|---|---|
| A1 | ✅ ★ **Summon wood**: place a temporary log as a platform or shield (uses a "wood" resource) | M |
| A2 | **Gnaw trees**: chop a background tree so it falls and becomes a bridge or ramp | M |
| A3 | **Build a dam**: stack logs in water to raise the water level and reach new areas | L |
| A4 | ✅ ★ **Grappling hook**: swing from branches or platform edges | M |
| A5 | ★ **Walk on water** while sprinting (open, waits for A6); ✅ swim and dive | M |
| A6 | ★ **Sprint** (postponed): faster running, arms behind the back (needed for A5) | S |
| A7 | **Tail slap**: ground pound / down attack using the beaver tail | S |
| A8 | **Wall slide + wall jump** | S |
| A9 | **Charged shuriken**: hold to throw a bigger, piercing one | S |
| A10 | **Limited shurikens**: ammo you pick up again from walls | S |
| A11 | **Combo slashes**: 2–3 hit sword chain with a finisher | M |

## B. Enemies & combat
| ID | Idea | Effort |
|---|---|---|
| B1 | ✅ ★ **Smarter AI**: chase the player, jump between platforms, keep distance | M |
| B2 | **Melee ninja**: charges and swings a sword (also telegraphed) | M |
| B3 | **Shield ninja**: blocks from the front, so you must dash behind or throw over | M |
| B4 | **Archer / sniper** on high platforms with long-range shots | S |
| B5 | **Boss fight**: a giant ninja beaver with phases | L |
| B6 | **Hit stop + particles**: tiny freeze, sparks and wood chips on hits | S |
| B7 | **Damage numbers / enemy health bars** | S |
| B8 | **Drops**: enemies drop hearts, wood or shurikens | S |
| B9 | **Colour-blind friendly warning**: "!" shape instead of only a red dot | S |

## C. Levels & world
| ID | Idea | Effort |
|---|---|---|
| C1 | ✅ **In-browser level editor** (the 2011 editor mode, done properly: drag rectangles, place enemies/trees, export JSON) | M |
| C2 | ✅ ~~**Use Tiled**~~ Text-based level format that people, the editor and AI can all edit (done as our own tile format, see `web/LEVELS.md`) | M |
| C3 | **Level 2: night forest** using the unused `Images/` moon and night backgrounds | M |
| C4 | ✅ ★ **Water level / river section** (pond and lake in level 1) (pairs with A3, A5) | L |
| C5 | **Level goal**: exit door / flag instead of "kill all enemies" | S |
| C6 | **Checkpoints** and respawn instead of a full restart | S |
| C7 | **Moving / falling platforms**, spikes, breakable crates | M |
| C8 | **Collectibles**: hidden golden logs, a per-level counter | S |
| C9 | **Level select / world map** | M |
| C10 | **Vertical level sections**: the camera follows up and down (now possible with the 8-way dash) | S |

## D. Art & audio
| ID | Idea | Effort |
|---|---|---|
| D1 | **Redraw the dash frames** in the hi-res style (currently the old 2011 brown beaver) | M |
| D2 | **Jump / fall / hurt / throw poses** for the hero (only walk + slash exist) | M |
| D3 | **Enemy walk + throw frames** (now only one pose, which waddles) | M |
| D4 | **Sound effects**: throw, impact, sword hit, enemy death, footsteps (now reused clips) | S |
| D5 | **Music**: forest theme + boss theme (the 2011 build had music, disabled for lag) | M |
| D6 | **Sharper trees and backgrounds**: redraw at a higher resolution (now upscaled) | M |
| D7 | **Weather and ambience**: falling leaves, fireflies, rain | S |

## E. Game structure & UX
| ID | Idea | Effort |
|---|---|---|
| E1 | **Pause menu** with resume, restart, volume and controls (the touch controls have one, still without volume) | S |
| E2 | **Settings**: volume, key remapping, screen shake on/off | M |
| E3 | ✅ ★ **Menu with a water section** (the 2011 idea: an animated main menu) | M |
| E4 | **Story intro**: a few comic panels telling who Shimito is | M |
| E5 | **Save progress** (unlocked levels, collectibles) in the browser | S |
| E6 | **Score / timer / rank** per level for replayability | S |
| E7 | **Gamepad support** | S |
| E8 | ✅ **Touch controls** for phones and tablets, with a fullscreen button | M |
| E9 | **Two-player co-op** on one keyboard / two gamepads (for you and your friend) | L |

## F. Tech & workflow
| ID | Idea | Effort |
|---|---|---|
| F1 | **Automated gameplay tests** (the frame-stepping checks used so far, as a test suite in CI) | M |
| F2 | **Texture atlas**: pack the sprites into one file for faster loading | S |
| F3 | **Upgrade to Phaser 4** (stable since April 2026) | M |
| F4 | **Lint + format** (ESLint/Prettier) and a CI check on pull requests | S |
| F5 | **Debug tools**: slow motion, free camera, invincibility toggle | S |
| F6 | **Installable web app (PWA)** and offline play | S |
