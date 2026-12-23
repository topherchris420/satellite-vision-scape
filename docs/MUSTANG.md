# The Mustangs, and vehicles that bend

Choose **Walk the site** and two 1994–95 Mustang convertibles are parked about 25 m ahead of you, both white over red leather: one with its white top up (`PNY 001`), one with a black top (`PNY 002`). They are left-hand drive, so get in on the left. `B` switches between the view from behind and the view from the character's own eyes, at the wheel or on foot.

They are fiction. They stand for nothing about the real site.

| In the lot                                                                                                                            | From the side window                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| ![The white Mustang convertible with its white top up in the car park, the black-topped one behind it](media/screens/mustang/lot.jpg) | ![Red pleated leather seats, door trim and steering wheel seen through the open side window](media/screens/mustang/cabin.jpg) |

## The car

The car is modelled in Blender, by a program. `native/Mustang` holds about 3,800 lines of Python that build every part from curves and measurements taken off photographs: panels with real shut lines, lamps with bowls behind fluted lenses, pleated seats, stitched belts, the horse on the wheel caps. Nothing is downloaded and there are no image textures. Change a number, run it again, and there is a new car.

```sh
pip install bpy==5.3.1 scipy          # Blender as a Python module
python native/Mustang/build.py --out mustang.glb      # about a minute; bakes the shading too
node scripts/pack-mustang.mjs mustang.glb             # writes public/assets/vehicles/*.glb
```

| File                 | Triangles | Size   | Used by                            |
| -------------------- | --------- | ------ | ---------------------------------- |
| `mustang.glb`        | 161,154   | 1.3 MB | the game, and the studio on phones |
| `mustang-studio.glb` | 619,154   | 3.8 MB | the path-traced studio             |

Both hold one wheel, drawn four times, so a car on screen is 219,312 triangles in the game and 744,000 in the studio. The game's copy is thinned by how far a change would move the _reflections_, not only the surface, because reflections are most of what one sees of a car: fewer than 1% of the points on its paint mirror something more than 5° away from where the full model would.

`src/game/vehicles/mustang/model.ts` reads the files, `geometry.ts` and `materials.ts` dress them, and doors, wheels, steering wheel and needles move on their own. The needles show the simulated engine speed and road speed. The physics does not use the model: `body.ts` has the car's outline as a few curves, and a test holds the two together.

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

There is no rigid car underneath. The body is a lattice of point masses joined by beams (`softbody/lattice.ts`, `mustang/SoftCar.ts`), solved 1,200 times a second. Beams are springs until they yield, then keep their new length, and past a limit they break. Tyres, suspension, engine and gearbox push on that lattice, and what the car hits is met by its nodes. A dent is what is left afterwards: the panels, lamps, doors, wheel positions, handling and engine all follow from it. The skin is carried by the nodes, creases where the metal has flowed, and shows primer and bare steel where it is worst.

A car that was bent and left is back in its bay, repaired, once you are 140 m from both.

## The 4x4s

The site's utility vehicles keep the rigid-body handling every recorded run depends on. Their bodywork is soft (`softbody/SoftSkin.ts`): when the physics reports a blow, it is replayed on a small lattice of that vehicle's structure and the panels follow. It listens and never answers back. The San Fierro cars built on the same bodywork dent too, up to twelve at a time.

## Not in Free Roam

Free Roam's runs are recorded, replayed and hashed vehicle by vehicle. The Mustangs leave the site before one starts and come back after it, and first-person view is off there, so every committed trace still reproduces. After Hours and the agent's vehicle lists ignore them.

`tests/mustang.test.ts` holds all of this: standing still, acceleration and braking, the nose shortening with speed, identical dents from identical drives, entry and exit on the left, absence from Free Roam, and that showing a 4x4's dents does not change its path.
