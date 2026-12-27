# Light, sky and HDR

How Pine Gap is lit, and which parts run on which tier. Everything here is presentation: none of it reaches the simulation, so a recorded run is the same run however it is drawn.

|                                           | Phone | Low | Medium | High, Ultra |
| ----------------------------------------- | ----- | --- | ------ | ----------- |
| Red ground lighting everything from below | yes   | yes | yes    | yes         |
| Daylight exposure and grade               | no    | yes | yes    | yes         |
| HDR output, on an HDR display             | no    | yes | yes    | yes         |
| Bounced light from the probes             | no    | no  | yes    | yes         |
| Volumetric clouds                         | no    | no  | no     | yes         |

Phones draw straight to the canvas with no post-processing, as they did before.

## Taking the Mustang out

Start in **Play**, choose the Mustang and drive off the asphalt onto the red dirt. Use the eye icon to set **Medium** or above. Select **Dusk** to see the long shadows and light in the dust. The driving blur switch is in the same quality menu. It lasts for this visit and stays off with reduced motion. Low and phones retain the simpler path.

- **Tires and dust.** Grounded wheels press a tread into dirt, gravel and grass. Asphalt gets a skid only when a tire slips. A seeded height field supplies the normal map, occlusion, roughness and broken edges. Wheel travel sets tread spacing. Wheel load changes how strongly the imprint reads. The relief is visual and leaves collision heights and grip alone. Dust and the brief jets at the wheels reuse the particle pool.
- **Sky and shadows.** Medium and higher use a generated 512 × 256 half-float HDR panorama from the atmospheric solve for the sky and the light reflected by materials. The sun disc, clouds and stars remain separate. This works on SDR screens too. The near shadow filter scales with the sun angle. For daylight play, shadow-map samples along each view ray stop at the first surface. Medium takes six samples, High ten and Ultra fourteen. The effect fades out as the camera rises above the player.
- **Water and foliage.** On High and Ultra the nearest visible pool or pond within 65 m gets a planar reflection. The basins share a 384 × 256 target updated every other frame. Leaf transmission estimates subsurface scattering from optical thickness and shadowed backlight. This is a thin-leaf approximation.
- **Speed and color.** At speeds above 5 m/s the shutter reprojects scenery through the previous camera. It protects the car's volume, rejects samples across depth edges and caps the streak at 12 pixels. A cut, pause or long stall resets it. This models camera motion, so independently moving objects have no separate velocity buffer. The existing ambient occlusion, bloom and time-of-day AgX grade finish the image. HUD text stays outside the effect.

## Global illumination

Shade at Pine Gap is not grey. The red ground lights the underside of a radome, a white dome lights the ground beside it, and a corridor between two sheds is darker than the open plain. The site's own light now does that.

- **Probes.** A grid of light probes 5 m apart covers the buildings, in seven layers that follow the terrain (`src/lib/gi/grid.ts`). Each stores first-order spherical harmonics for red, green and blue: how much light arrives, and mostly from where.
- **Solving.** A web worker path-traces them (`trace.ts`, `solve.ts`). Every pass sends the same evenly spread rays from every probe against the site's buildings, domes and ground. A ray that escapes brings back the sky; one that lands brings back direct sun if nothing shades it, the site's lamps after dark, and what the previous pass found there. Each pass adds a bounce.
- **Reading a probe.** Two bands of harmonics read back linearly go below zero when most of the light comes from one side, as it does near a lamp. At night that was 35% of the values stored, and it left dark patches on walls beside lamps. `read.ts` uses a non-linear reading that is never negative, in the solver and the shaders alike.
- **Shading.** The probes are one half-float 3D texture. A surface multiplies its ordinary ambient light by the ratio between its own probe and an unobstructed plain's (`sky/shaderChunks.ts`), so in the open nothing changes and the sky's fine detail is kept. The programs always contain the lookup, at zero strength until a solution arrives, so nothing recompiles.
- **No clock, no random number.** The same scene and light always give the same volume. `tests/gi-solver.test.ts` holds it to cases with known answers.

The current time of day is solved first and the other two after it, so changing the light later is immediate. Until the first arrives (a few seconds) the ambient light is the open plain's.

**Limits.** Bounced light is static: doors and vehicles neither block nor add to it, though they receive it. The Mustangs carry their own dark patch for the ground under them. Detail finer than a probe cell is left to the ambient occlusion pass.

## Clouds

On High and Ultra the cumulus have depth (`sky/CloudVolume.ts`). A tiling volume of noise is grown on the GPU once. Clouds are carved from it by the coverage field that already casts their shadows on the plain, so a cloud and its shadow belong to each other. Rays march through them, with a second march toward the sun for self-shadowing, into a panorama of the upper sky. One of its 48 tiles is refreshed each frame, so the cost per frame is one small tile. Medium and Low keep the flat layer, as do phones, and High shows it until the first panorama is complete.

## HDR output

No surface may send more light to the camera than the sun’s own disc plus a margin (`src/lib/cap-light.ts`). A half-float picture holds numbers up to 65,504; a glint off chrome could pass that, and bloom then spread the one infinite pixel until the whole screen was black.

The scene has always been computed in high dynamic range and then tone-mapped to a standard one. On a display with headroom it can now use it (`sky/HdrOutput.tsx`).

WebGL can only give the page eight bits per channel, ending at white. So the grade writes the usual picture into RGB and, into alpha, one over how many times brighter than white the light was. A floating-point WebGPU canvas laid over the WebGL one divides it back out in the same frame. Sun, lamps and chrome go up to two stops over white; everything below white is the same picture.

It turns on by itself when the browser reports an HDR display and has WebGPU. `?hdr=0` keeps it off, and `?hdr=1` asks for it regardless. If the graphics context is lost while it is on, that is remembered in this browser and it stays off.

## What was checked, and what was not

- The HDR canvas was read back in Chromium with patches of known brightness. Values meant to be 2× and 3.2× white came back as 1.351 and 1.654 on the extended sRGB scale, against 1.353 and 1.658 expected.
- It has **not** been seen on a physical HDR display, and no frame rate has been measured for any of this on real graphics hardware. The images were made with a software renderer. [Performance](PERFORMANCE.md) describes a laptop that was already limited by its GPU; the resolution and tier controls described there still apply.
