#!/bin/sh
# Regenerate the SIMD AudioWorklet kernel with Zig 0.14.1's bundled clang.
set -eu
cd "$(dirname "$0")/../.."
zig cc -target wasm32-freestanding -msimd128 -O3 -ffreestanding -fno-builtin \
  -nostdlib -Wl,--no-entry -Wl,--export-memory -Wl,--strip-all \
  scripts/audio/binaural.c -o public/assets/joyride/binaural.wasm
