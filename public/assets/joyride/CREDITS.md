# Joyride assets

**`rush.webp`, `flight.webp`, `duel.webp`, `pursuit.webp` and the three `*-dry.webp` images** are original staged
frames rendered in Joyride. They use the game's models, fictional course and
historical exterior reconstruction. They illustrate each event in the menu.

**`storm-sky.webp`** is made from the HDRI [Table Mountain 1 (Pure Sky)](https://polyhaven.com/a/table_mountain_1_puresky) by Greg Zaal, with sky edits by Jarod Guest, from Poly Haven. It is released under [CC0](https://polyhaven.com/license), so credit is not required. It is given with thanks.

It is the upper half of the panorama, resized and turned so its sun stands where the game's does. Each channel is stored as `sqrt(c / (1 + c))`, which `src/game/joyride/skylight.ts` undoes.

**`kemar.bin`** contains processed head-related impulse responses from Bill Gardner
and Keith Martin, *HRTF Measurements of a KEMAR Dummy-Head Microphone*, MIT
Media Lab Machine Listening Group, 1994. [Original database](https://sound.media.mit.edu/resources/KEMAR.html).
The source is `MIT_KEMAR_normal_pinna.sofa` from [libmysofa](https://github.com/hoene/libmysofa/tree/main/share).
Joyride preserves the 710 directions and derives low-frequency interaural delays
and diffuse-field equalised minimum-phase filters. See `scripts/audio/pack-kemar.py`.

> This data is Copyright 1994 by the MIT Media Laboratory. It is provided free
> with no restrictions on use, provided the authors are cited when the data is
> used in any research or commercial application.
