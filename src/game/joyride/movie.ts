import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Output,
  WebMOutputFormat,
  canEncodeAudio,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import type { JoyrideAudio } from "./audio";

type Mix = JoyrideAudio["filmMix"];
export interface Film {
  width: number;
  height: number;
  mix?: Mix;
  pixels?(previous?: ImageData): Promise<ImageData> | undefined;
}
export interface FilmFrame {
  width: number;
  height: number;
  mix?: ReturnType<Mix>;
}

const fps = 30;
const sampleRate = 48000;

/** Lock orientation and dimensions before painting. Always include the
 * last tick, which may be the hit itself when paused mid-collision. */
export function filmPlan(size: Film, duration: number, speed: number) {
  const { width, height } = size;
  const scale = Math.min(1, 1280 / Math.max(width, height), 720 / Math.min(width, height));
  const even = (n: number) => Math.max(2, 2 * Math.round((n * scale) / 2));
  const frames = 1 + Math.ceil((duration * fps) / speed - 1e-8);
  return {
    width: even(width),
    height: even(height),
    frames,
    samples: (frames * sampleRate) / fps,
    time: (i: number) => Math.min(duration, (i * speed) / fps),
  };
}

type Paint = (target: FilmFrame, time: number, lapse: number, dt: number) => HTMLCanvasElement;

/** Step the simulation, Web Audio and video clocks together. Waiting for a
 * slow GPU or encoder can never drop a hit or change the pitch of a pass. */
export async function makeMovie(
  film: Film,
  duration: number,
  speed: number,
  paint: Paint,
  progress: (percent: number) => void,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { width, height, frames, samples, time } = filmPlan(film, duration, speed);
  const bitrate = Math.max(1500000, width * height * 8);
  const codec = await getFirstEncodableVideoCodec(["vp9", "vp8"], { width, height, bitrate });
  if (!codec) throw new Error("No WebM video encoder");
  if (film.mix && !(await canEncodeAudio("opus", { sampleRate, numberOfChannels: 2 })))
    throw new Error("No Opus encoder");
  signal.throwIfAborted();

  // The compositor can switch back to WebGL on any frame. Keep the
  // encoding surface stable and reuse the CPU raster on WebGPU.
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const copy = canvas.getContext("2d", { alpha: false })!;
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 1 });
  output.addVideoTrack(video, { frameRate: fps });
  const ctx = film.mix ? new OfflineAudioContext(2, samples, sampleRate) : null;
  const audio = ctx && new AudioBufferSource({ codec: "opus", bitrate: 192000 });
  if (audio) output.addAudioTrack(audio);
  const mix = ctx ? film.mix!(ctx) : undefined;
  const target = { width, height, mix };
  let pixels: ImageData | undefined;
  let rendered: Promise<AudioBuffer> | undefined;
  // Cancel outstanding ear-filter requests if the player leaves during setup.
  const release = () => mix?.dispose();
  signal.addEventListener("abort", release, { once: true });
  try {
    await mix?.ready;
    signal.throwIfAborted();
    await output.start();
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const at = time(i);
      const image = paint(target, at, i ? at - time(i - 1) : 0, 1 / fps);
      // Initiate both paths synchronously with paint, before presentation.
      const transfer = film.pixels?.(pixels);
      if (transfer) {
        pixels = await transfer;
        signal.throwIfAborted();
        copy.putImageData(pixels, 0, 0);
      } else copy.drawImage(image, 0, 0, width, height);
      await video.add(i / fps, 1 / fps);
      signal.throwIfAborted();
      if (ctx) {
        // Schedule each stop by absolute sample time so 128-sample render
        // quanta cannot accumulate drift against the 1600-sample frames.
        const stop = i + 1 < frames ? ctx.suspend((i + 1) / fps) : null;
        if (rendered) await ctx.resume();
        else rendered = ctx.startRendering();
        if (stop) await Promise.race([stop, rendered]);
      }
      progress(Math.floor(((i + 1) * 99) / frames));
      // Yield for cancel, progress and visibility events even with audio off.
      if (!ctx) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    video.close();
    if (audio && rendered) {
      const buffer = await rendered;
      // Ramp both channels equally at the edit boundaries to prevent clicks.
      for (let ear = 0; ear < 2; ear++) {
        const data = buffer.getChannelData(ear);
        for (let i = 0; i < 480; i++) {
          data[i] *= i / 480;
          data[data.length - 1 - i] *= i / 480;
        }
      }
      signal.throwIfAborted();
      await audio.add(buffer);
      audio.close();
    }
    await output.finalize();
    signal.throwIfAborted();
    return new Blob([output.target.buffer!], { type: "video/webm" });
  } finally {
    signal.removeEventListener("abort", release);
    if (!signal.aborted) release();
    // A cancelled OfflineAudioContext has no close(). Let it finish empty
    // instead of retaining a graph suspended between two frames.
    if (rendered && ctx?.state === "suspended") void ctx.resume().catch(() => {});
    if (output.state === "started") await output.cancel();
  }
}
