# The Mustang studio: path tracing in the browser

`/mustang` shows the white Mustang convertible on its own, path traced on the GPU by **Photon**, a renderer written for it in `src/lib/photon`. No graphics library is involved: the acceleration structure, the sky, the materials, the light transport, the denoiser, the glare and the tone curve are all in that folder. The game itself still draws with three.js; the studio is where a custom engine can go as far as light physics allows.

It needs WebGPU, which current Chrome, Edge and Safari have. Anywhere else the page falls back to the game's own WebGL car under the same sky, and says so.

| Control          | Does                                                                    |
| ---------------- | ----------------------------------------------------------------------- |
| Drag             | Turns round the car                                                     |
| Scroll, pinch    | Comes closer or moves away                                              |
| Lighting         | Desert noon, golden hour, dusk with the lamps on, a softbox studio      |
| Paint            | White, black, and a red metallic for the flakes                         |
| Depth of field   | A lens at f/2.8, focused on the car                                     |
| `H`              | Hides the controls                                                      |
| `?engine=raster` | Forces the WebGL fallback; `?hdr=0` or `?hdr=1` forces the output range |

| Desert noon                                                                                                                        | Golden hour                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![The white Mustang path traced at noon on an asphalt lot, with two radomes on the horizon](media/screens/mustang/photon-noon.jpg) | ![The same car in low, warm sunlight](media/screens/mustang/photon-golden-hour.jpg)                                                                                                 |
| **Dusk, lamps on**                                                                                                                 | **Studio, black and red metallic**                                                                                                                                                  |
| ![The car at dusk with its headlamps lighting the ground ahead](media/screens/mustang/photon-dusk-lamps.jpg)                       | ![The car in black under softboxes](media/screens/mustang/photon-studio-black.jpg) ![The car in red metallic under softboxes](media/screens/mustang/photon-studio-red-metallic.jpg) |

## How a picture is made

Every frame adds one or more **samples** to every pixel: a ray from a thin lens, followed through up to six scattering events. The picture is the running average, so it sharpens while you look and starts again when you move.

- **Geometry.** The car is the Blender model the game drives (see [The Mustangs](MUSTANG.md)), with nothing thinned out: 744,000 triangles once its wheel is placed four times. Phones get the game's lighter copy. A binned surface-area-heuristic BVH is built in a worker (`bvh.ts`) and walked on the GPU nearest child first.
- **Sky.** Sunlight is integrated through a spherical atmosphere of air molecules (Rayleigh), desert dust (Mie, Cornette–Shanks phase) and ozone (`sky.ts`). That gives the sky's colour from the sun's position, the sun's own colour through the air (it reddens near the horizon on its own), and the haze over the distant ground. Units are physical: sunlight on the ground at noon comes out near 90,000 lux, so the camera's exposure is set in EV100 like a real camera's.
- **Light.** At every surface the sun and the studio's softboxes are sampled directly, and the scattered ray is followed too. Multiple importance sampling (power heuristic) weighs the two, so small bright sources and sharp reflections are both clean. Everything the scattered rays find, the ground, the radomes, the car's own interior, lights what they leave: global illumination with no ambient term.
- **Materials** (`scene.ts`), each from measured values:
  - **Paint:** a clear coat (index 1.5, Fresnel-weighted, roughness 0.035, with orange peel) over a pigmented base. Metallic paints have flakes: 40-micron mirrors at random tilts inside the base, which sparkle and resolve into a sheen as the samples add up.
  - **Chrome:** chromium's 55% reflectance at normal incidence, rising to white at grazing angles.
  - **Wheels:** clear-coated cast aluminium.
  - **Glass:** a thin sheet of index 1.52 with its green tint. Reflection and transmission follow the Fresnel equations, including light bouncing inside the sheet, and the windshield's shadow is tinted rather than black.
  - **Rubber, vinyl, leather, carpet:** dielectrics with their own roughness. What their surface does not reflect is diffused, so they never reflect more light than arrives.
  - **Leather, vinyl, cloth, carpet** also have grain too fine to model, as a tilt of the surface.
  - **Lamps:** a mirror bowl and a bulb behind a fluted lens, all modelled. At dusk the bulb glows, the bowl gathers its light forwards, and a rectangle ahead of each headlamp, sampled directly like the softboxes, throws about 90,000 cd/m² on the ground.
- **Ground.** An invented car park, made up by the shader as rays land on it: crushed rock a centimetre across, each stone with its own grey and tilt, standing proud of darker binder; cracks, oil where engines stand, red dust that settles between the stones, and bay lines worn off the stone tops first. Beyond it are a plain and a low ridge under twelve kilometres of haze, neither copied from the real place. In the studio the floor curves up into the backdrop.
- **Microfacets.** All glossy reflection is GGX with Smith shadowing, sampled from the distribution of visible normals (Heitz 2018), so few samples are wasted on directions a surface cannot reflect into.
- **Noise.** While the picture is young, an edge-avoiding à-trous wavelet filter (Dammertz et al. 2010) smooths the light, not the textures. It stops at edges in depth and normal, and wherever brightness differs by more than the pixels' own measured noise explains (the variance guide of SVGF, Schied et al. 2017). A settled pixel has no noise left, so it is left alone. Through a window, the filter follows the edges of what is behind the glass.
- **Glare.** A quarter-size copy of the light is spread by a lens-like point spread (a wide core and a long faint tail) and mixed back in at 1.5%.
- **Display.** Exposure in EV100, then the AgX tone curve. On an HDR display, the canvas is floating point with extended range: below white it is the same picture, and highlights (sun on chrome, headlamps) carry on up to four times white.

## Speed

The frame rate on a real GPU has **not** been measured: every image here was made on SwiftShader, Chromium's software Vulkan. These times are from the **Mustang studio render** workflow on a GitHub-hosted runner, at 640 × 360 and 16 samples. Runners differ: the filter, unchanged, took 0.9 s longer in one run than in the one before.

| Preset               | GPU time a sample | Filter, glare, tone map |
| -------------------- | ----------------- | ----------------------- |
| Desert noon          | 3.4 s             | 2.3 s                   |
| Golden hour          | 3.5 s             | 2.3 s                   |
| Dusk, lamps on       | 3.0 s             | 2.3 s                   |
| Studio, black        | 3.9 s             | 2.3 s                   |
| Studio, red metallic | 4.3 s             | 2.3 s                   |

A graphics card is far faster at this kind of work; how much faster here is unmeasured.

The page manages its own load. It measures the GPU time of each sample with timestamp queries and adds as many samples a frame as fit in 14 ms. While you drag, it renders at half resolution and one sample a frame, then returns to full resolution when you let go. It renders at most 2.4 million pixels and stops after 2,048 samples (`?spp=` changes that), so a settled picture costs nothing.

`scripts/capture-mustang-studio.mjs` renders every preset in headless Chromium and writes `timings.json` with times like those above. The workflow runs it on every pull request that touches the studio and prints the times in the job log; the pictures are in its artifact.

## In the game

Two things changed for the Mustangs at Pine Gap itself:

- **Reflections of the real surroundings.** On High and Ultra, every Mustang within 45 m of the camera gets a cube camera at its centre that captures the site around it, one face a frame in all (the car most in view first), prefiltered for rough and smooth surfaces (`src/components/site/MustangReflections.tsx`). Paint, chrome and glass reflect the lot, the buildings, the other car and the domes instead of the sky alone. A parked car is captured once; a driven one again every 1.5 m. It only reads the scene.
- **Glass reflects at full strength.** The windshield was drawn 13% opaque, and its reflection was weakened by the same 13%. It now uses premultiplied blending: what passes through is weighted by opacity, the reflection is added on top as the Fresnel equations say.

| In the game, before and after, on the Fox-body car that was here first                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![The front wheel: before, the alloy reflects blue sky and orange light; after, the lot and the wheel arch](media/screens/mustang/game-before-after-wheel.jpg) |
| ![The parked Mustang from the front: after, the paint and lamps reflect the lot](media/screens/mustang/game-before-after-front.jpg)                            |
| ![The parked Mustang at dusk, before and after](media/screens/mustang/game-before-after-dusk.jpg)                                                              |
