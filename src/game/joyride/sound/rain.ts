import { Vector3, type Object3D } from "three";
import { pattern, rate } from "./drops";
import type { JoyrideState } from "../model";
import { RAIN } from "../presentation";
import { roadVector } from "../wreck";
import type { Soundstage, Voice } from "./mixer";

const bank: AudioBuffer[] = [];
let preparing = false;

function buffer(data: Float32Array<ArrayBuffer>, ctx?: BaseAudioContext) {
  const sound = ctx
    ? ctx.createBuffer(1, data.length, rate)
    : new AudioBuffer({ numberOfChannels: 1, length: data.length, sampleRate: rate });
  sound.copyToChannel(data, 0);
  return sound;
}

/** Run alongside sky and car loading, before the audio device opens.
 * No worker or standalone AudioBuffer? A voice can prepare its own layer. */
export function prepareRain() {
  if (
    preparing ||
    bank.length === 6 ||
    typeof AudioBuffer === "undefined" ||
    typeof Worker === "undefined"
  )
    return;
  try {
    const worker = new Worker(new URL("./rain.worker.ts", import.meta.url), { type: "module" });
    preparing = true;
    const close = () => {
      worker.terminate();
      preparing = false;
    };
    worker.onerror = close;
    worker.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>[]>) => {
      try {
        for (let i = 0; i < data.length; i++) bank[i] ??= buffer(data[i]);
      } catch {
        // Some browsers only allow buffers made through an open context.
      } finally {
        close();
      }
    };
  } catch {
    // A restricted page can disallow background workers.
  }
}

function layer(index: number) {
  return (voice: Voice) => {
    const { ctx } = voice;
    const samples = (bank[index] ??= buffer(pattern(index), ctx));
    const source = voice.keep(ctx.createBufferSource());
    source.buffer = samples;
    source.loop = true;
    const volume = ctx.createGain();
    volume.gain.value = 0;
    source.connect(volume).connect(voice.input);
    source.start(0, (voice.serial * 0.38197) % samples.duration);
    return (gain: number, pace: number) => {
      volume.gain.setTargetAtTime(gain, ctx.currentTime, 0.07);
      source.playbackRate.setTargetAtTime(pace, ctx.currentTime, 0.04);
    };
  };
}

// The seat is 36 cm left of centre. Listen through the inside surfaces.
const patches = [
  {
    name: "rainLeft",
    p: new Vector3(0.493, 1.1, 0.505),
    n: new Vector3(0.486, 1.826, 1).normalize(),
  },
  {
    name: "rainRight",
    p: new Vector3(-0.34, 1.1, 0.575),
    n: new Vector3(-0.16, 1.79, 1).normalize(),
  },
  { name: "rainTop", p: new Vector3(0.405, 1.338, -0.39), n: new Vector3(0, 1, 0) },
];
const send = { radius: 1.65, level: 1, own: true };
const normal = new Vector3(),
  incoming = new Vector3(),
  contact = new Vector3();
const fall = new Vector3(RAIN.x, -RAIN.low - RAIN.span * 0.5, RAIN.z);

export function rainOnCar() {
  const sounds = patches.map((_, i) => {
    const sparse = layer(i);
    const dense = layer(i + 3);
    return (voice: Voice) => {
      const drops = sparse(voice),
        shower = dense(voice);
      return ({ flux, pace }: { flux: number; pace: number }) => {
        // Crossfade in more contacts as the car drives into the rain.
        // Changing density must not change the resonances of the panel.
        drops(0.083 * Math.sqrt(Math.min(1, flux * 2.8)), pace);
        shower(0.052 * Math.sqrt(Math.max(0, flux - 0.22)), pace);
      };
    };
  });
  return (stage: Soundstage, r: JoyrideState, body: Object3D, rain: number, pace: number) => {
    if (!rain || preparing || r.takedown?.crash) return;
    roadVector(r.car.s, r.car.speed, r.lateral, r.vertical, incoming).sub(fall);
    for (let i = 0; i < patches.length; i++) {
      const { p, n, name } = patches[i];
      normal.copy(n).applyQuaternion(body.quaternion);
      const flux = rain * Math.max(0, normal.dot(incoming) / -fall.y);
      contact.copy(p).applyQuaternion(body.quaternion).add(body.position);
      stage.loop(name, contact, send, sounds[i], { flux, pace });
    }
  };
}
