# The Mustangs, and vehicles that bend

Choose **Drive the Mustang** on the landing card and you are at the driver’s door of a white 1994–95 Mustang convertible with a red cabin; the game opens it and lets you in. Or choose **Walk the site**: two of them are parked about 25 m ahead of you, both white over red leather, one with its white top up (`PNY 001`), one with a black top (`PNY 002`). They are left-hand drive, so get in on the left. `B`, or the eye button on a touch screen, switches between the view from behind and the view from the character's own eyes, at the wheel or on foot.

They are fiction. They stand for nothing about the real site.

| In the lot                                                                                                                            | Through the side window, path traced in the studio                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| ![The white Mustang convertible with its white top up in the car park, the black-topped one behind it](media/screens/mustang/lot.jpg) | ![Red pleated leather seats in low sun, the steering wheel throwing its shadow on them](media/screens/mustang/cabin.jpg) |

![Driving the white Mustang: into the red cabin, out between the workshops and past the radomes](media/mustang-drive.gif)

*The running game at its own speed ([MP4](media/mustang-drive.mp4)). A script pressed the player’s keys; every frame was drawn by software graphics, one at a time.*

## The car

The car is modelled in Blender, by a program. `native/Mustang` holds about 4,350 lines of Python that build every part from curves and measurements taken off photographs: panels with real shut lines, lamps with bowls behind fluted lenses, pleated seats, stitched belts, the horse on the wheel caps. Nothing is downloaded and there are no image textures. Change a number, run it again, and there is a new car.

```sh
pip install bpy==5.3.1 scipy          # Blender as a Python module
python native/Mustang/build.py --out mustang.glb      # about a minute; bakes the shading too
node scripts/pack-mustang.mjs mustang.glb             # writes public/assets/vehicles/*.glb
```

| File                 | Triangles | Size   | Used by                            |
| -------------------- | --------- | ------ | ---------------------------------- |
| `mustang-phone.glb`  | 49,330    | 0.6 MB | the game on phones and tablets     |
| `mustang.glb`        | 169,418   | 1.4 MB | the game, and the studio on phones |
| `mustang-studio.glb` | 665,707   | 4.0 MB | the path-traced studio             |

Each holds one wheel, drawn four times, so a car on screen is 85,885 triangles on a phone, 232,214 in the game elsewhere and 801,715 in the studio. The game's copy is thinned by how far a change would move the _reflections_, not only the surface, because reflections are most of what one sees of a car: fewer than 1% of the points on its paint mirror something more than 5° away from where the full model would.

`src/game/vehicles/mustang/model.ts` reads the files, `geometry.ts` and `materials.ts` dress them, and doors, wheels, steering wheel and needles move on their own. The needles show the simulated engine speed and road speed. The physics does not use the model: `body.ts` has the car's outline as a few curves, and a test holds the two together.

Under the car lies its own dark (`ContactShade.ts`): how much of the sky the body and tyres hide from each patch of ground, worked out from their real sizes and laid over whatever the car stands on. The sun’s shadow alone left the car looking as if it hovered.

Each number plate carries a mark etched between its letters and its digits: 庚午 on the white-topped car, a small emblem on the black-topped one. In the game they are filled with the same black as the lettering and drawn as heavy, so they show from the car behind. The studio's plate, which has no lettering, keeps them as bare cuts, barely darker than the plate. `native/Mustang/marks.py` draws both; `python marks.py ../../src/game/vehicles/mustang/plateMarks.ts` writes them out for the game.

It is a likeness, not an official product: the tyre brand is invented, the badge on the tail is a plain oval, and the horse is drawn from scratch.

### In Godot and Unreal

`native/Mustang/showroom` is a small Godot 4.5 project (Forward+) that loads the same `mustang.glb` and photographs it. It is how the model was checked in a second engine.

```sh
godot --path native/Mustang/showroom -- --car "$PWD/mustang.glb"                # walk round it
godot --path native/Mustang/showroom -- --car "$PWD/mustang.glb" --out "$PWD"   # take pictures
```

![The car in Godot's Forward+ renderer: from the front, and into the red cabin](media/screens/mustang/godot.jpg)

For Unreal Engine, export an FBX (or a `.blend`) with every moving part as its own object, at true scale, with its origin where it turns:

```sh
python native/Mustang/build.py --fbx Mustang.fbx --blend Mustang.blend
```

The FBX has been read back and measured (4.615 m long, wheels on their hubs, doors on their hinges), but **it has not been opened in Unreal**, which was not available where this was made. Its materials arrive by name with colour, roughness and metalness; `paint`, `alloy`, `badge` and `tail_red` want the Clear Coat shading model, and `glass`, `flute` and everything starting `lens` want Thin Translucent.

## Seeing it properly

`/mustang` path traces the same car on its own, with a physical sky, bounced light and high dynamic range output; in the game, the Mustang nearest the camera reflects its real surroundings on High and Ultra. See [The Mustang studio](MUSTANG_STUDIO.md).

## The soft body

There is no rigid car underneath. The body is a lattice of point masses joined by beams (`softbody/lattice.ts`, `mustang/SoftCar.ts`), solved 1,200 times a second. Beams are springs until they yield, then keep their new length, and past a limit they break. Tyres, suspension, engine and gearbox push on that lattice, and what the car hits is met by its nodes. A dent is what is left afterwards: the panels, lamps, doors, wheel positions, handling and engine all follow from it. The skin is carried by the nodes and creases where the metal has flowed.

The paint follows from the same crash (`mustang/paintDamage.ts`). Enamel holds on across a dent and lets go in places along the crest of a fold, in angular flakes with grey primer at the edge and bare steel in the middle; the shader and the mesh share one formula for the folds (`softbody/folds.ts`), so the paint breaks where the panel is really bent. Each place on the car that can touch something also remembers how far it was dragged and along which axis, and the scratches run that way: the shine goes first, then the colour, then the primer. Bumper covers, sills and the spoiler are painted plastic, so they show dark plastic and never metal. This record is only for the paint; nothing in the simulation reads it.

Black sheets hang a few centimetres behind the panels, so that a gap looks into shadow and not through the car. In a crash they must not come out through the paint, so they are cut into pieces of at most 0.3 m that can follow a dent, they give way 1.45 times as far as the metal in front of them, they do not fold, and once the metal around them is damaged they are drawn 18 cm further from the eye.

A car that was bent and left is back in its bay, repaired, once you are 140 m from both.

## The 4x4s

The site's utility vehicles keep the rigid-body handling every recorded run depends on. Their bodywork is soft (`softbody/SoftSkin.ts`): when the physics reports a blow, it is replayed on a small lattice of that vehicle's structure and the panels follow. It listens and never answers back. The San Fierro cars built on the same bodywork dent too, up to twelve at a time.

## Not in Free Roam

Free Roam's runs are recorded, replayed and hashed vehicle by vehicle. The Mustangs leave the site before one starts and come back after it, and first-person view is off there, so every committed trace still reproduces. After Hours and the agent's vehicle lists ignore them.

`tests/mustang.test.ts` holds all of this: standing still, acceleration and braking, the nose shortening with speed, identical dents from identical drives, the sheets behind the panels staying behind them in an off-centre crash, scrapes on the side that touched and along the way it slid, that the record of them does not change its path, entry and exit on the left, absence from Free Roam, that showing a 4x4's dents does not change its path, what is on the two plates, that a helmet fits under the soft top, that the dark under the car follows the ground, and the short way in from the landing card.
