# Joyride assets

**`storm-sky.webp`** is made from the HDRI [Table Mountain 1 (Pure Sky)](https://polyhaven.com/a/table_mountain_1_puresky) by Greg Zaal, with sky edits by Jarod Guest, from Poly Haven. It is released under [CC0](https://polyhaven.com/license), so credit is not required. It is given with thanks.

It is the upper half of the panorama, resized and turned so its sun stands where the game's does. Each channel is stored as `sqrt(c / (1 + c))`, which `src/game/joyride/skylight.ts` undoes.
