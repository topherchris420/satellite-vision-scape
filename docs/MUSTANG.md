# The Mustangs, and vehicles that bend

Choose **Walk the site** and two Fox-body Mustang convertibles are parked about 25 m ahead of you: an LX 5.0 in Oxford White over a full Scarlet Red interior (`FOX 001`), and one in Vibrant White with white leather seats and door inserts over red carpet, dash and trim (`FOX 002`). They are left-hand drive, so get in on the left. `B` switches between the view from behind and the view from the character's own eyes, at the wheel or on foot.

They are fiction. They stand for nothing about the real site.

| In the lot                                                                                                                                                     | From the driver's eyes                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Two white Fox-body Mustang convertibles in the car park, one being driven, with the instrumentation dish and a radome behind](media/screens/mustang/lot.jpg) | ![Looking over a red steering wheel, both gloved hands on the rim, at the car park and a parked 4x4](media/screens/mustang/drivers-eye.jpg) |

## The car

The bodywork is not a downloaded model. `src/game/vehicles/mustang/body.ts` describes the car as a solid and extracts its surface when the game starts, with doors, wheels, steering wheel and instrument needles as separate parts. The needles show the simulated engine speed and road speed.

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
