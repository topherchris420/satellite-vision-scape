/// <reference types="@webgpu/types" />
import { BLOOM, DENOISE, PATH_TRACE, PRESENT } from "./shaders";
import type { PackedCar } from "./scene";
import { SUN_RADIUS, SUN_SOLID_ANGLE, type SkyMap } from "./sky";
import { exposureFromEv100, orbitBasis, type LightingPreset, type OrbitCamera } from "./presets";

/**
 * Photon: a progressive path tracer on WebGPU compute. Each `render` adds one or more
 * samples per pixel to a running sum, filters the sum while it is still noisy, adds
 * lens glare and tone maps it to the canvas, in high dynamic range where the display
 * has it. Nothing here comes from a graphics library: the hierarchy, the sky, the
 * materials and the light transport are all in this folder.
 */

export interface PhotonStats {
  samples: number;
  /** GPU time of one sample over the whole picture, ms (timestamp queries), or null. */
  sampleMs: number | null;
  /** GPU time of denoise, glare and tone mapping, ms, or null. */
  postMs: number | null;
  /** Wall time between frames, ms. */
  frameMs: number;
  width: number;
  height: number;
  hdr: boolean;
  adapter: string;
}

const UNIFORM_FLOATS = 132;
const DENOISE_STEPS = [1, 2, 4, 8, 16];

export interface PhotonOptions {
  /** "auto" follows the display; "on" and "off" force it. */
  hdr?: "auto" | "on" | "off";
  maxSamples?: number;
}

export class Photon {
  private context: GPUCanvasContext;
  private format: GPUTextureFormat;
  readonly hdr: boolean;
  private uniform: GPUBuffer;
  private uniformData = new ArrayBuffer(UNIFORM_FLOATS * 4);
  private f32 = new Float32Array(this.uniformData);
  private u32 = new Uint32Array(this.uniformData);
  private steps: GPUBuffer[];
  private tracePipe: GPUComputePipeline;
  private denoisePipe: GPUComputePipeline;
  private bloomDown: GPUComputePipeline;
  private bloomX: GPUComputePipeline;
  private bloomY: GPUComputePipeline;
  private presentPipe: GPURenderPipeline;
  private nodes: GPUBuffer | null = null;
  private geo: GPUBuffer | null = null;
  private shade: GPUBuffer | null = null;
  private mats: GPUBuffer | null = null;
  private sky: GPUBuffer | null = null;
  private skySize: [number, number] = [1, 1];
  private accum: GPUBuffer | null = null;
  private gbuf: GPUBuffer | null = null;
  private lightA: GPUBuffer | null = null;
  private lightB: GPUBuffer | null = null;
  private small: GPUBuffer | null = null;
  private tmp: GPUBuffer | null = null;
  private groups: {
    trace: GPUBindGroup;
    denoise: GPUBindGroup[];
    bloom: [GPUBindGroup, GPUBindGroup, GPUBindGroup];
    present: GPUBindGroup;
  } | null = null;
  private width = 0;
  private height = 0;
  private sample = 0;
  private dirty = true;
  private seed = 1;
  private lastFrame = 0;
  private query: { set: GPUQuerySet; resolve: GPUBuffer; read: GPUBuffer; busy: boolean } | null =
    null;
  readonly stats: PhotonStats;
  maxSamples: number;
  bounces = 6;
  denoise = 1;
  bloom = 0.015;
  lampsLit = false;

  static async create(canvas: HTMLCanvasElement, options: PhotonOptions = {}): Promise<Photon> {
    if (!("gpu" in navigator) || !navigator.gpu) throw new Error("WebGPU is not available");
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) throw new Error("No WebGPU adapter");
    const timed = adapter.features.has("timestamp-query");
    const device = await adapter.requestDevice({
      requiredFeatures: timed ? ["timestamp-query"] : [],
      requiredLimits: {
        maxStorageBufferBindingSize: Math.min(
          adapter.limits.maxStorageBufferBindingSize,
          512 * 1024 * 1024,
        ),
        maxStorageBuffersPerShaderStage: Math.min(
          adapter.limits.maxStorageBuffersPerShaderStage,
          8,
        ),
      },
    });
    const info = adapter.info;
    const name =
      [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(" ") || "WebGPU";
    return new Photon(device, canvas, name, timed, options);
  }

  private constructor(
    readonly device: GPUDevice,
    readonly canvas: HTMLCanvasElement,
    adapterName: string,
    timed: boolean,
    options: PhotonOptions,
  ) {
    this.maxSamples = options.maxSamples ?? 4096;
    const context = canvas.getContext("webgpu");
    if (!context) throw new Error("No WebGPU canvas context");
    this.context = context;
    const wantHdr =
      options.hdr === "on" ||
      (options.hdr !== "off" &&
        typeof matchMedia === "function" &&
        matchMedia("(dynamic-range: high)").matches);
    let hdr = false;
    let format: GPUTextureFormat = navigator.gpu.getPreferredCanvasFormat();
    if (wantHdr) {
      try {
        context.configure({
          device,
          format: "rgba16float",
          alphaMode: "opaque",
          toneMapping: { mode: "extended" },
        });
        format = "rgba16float";
        hdr = true;
      } catch {
        hdr = false;
      }
    }
    if (!hdr) context.configure({ device, format, alphaMode: "opaque" });
    this.format = format;
    this.hdr = hdr;
    this.stats = {
      samples: 0,
      sampleMs: null,
      postMs: null,
      frameMs: 0,
      width: 0,
      height: 0,
      hdr,
      adapter: adapterName,
    };

    this.uniform = device.createBuffer({
      size: UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.steps = DENOISE_STEPS.map((s) => {
      const b = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM,
        mappedAtCreation: true,
      });
      new Uint32Array(b.getMappedRange()).set([s, 0, 0, 0]);
      b.unmap();
      return b;
    });
    const module = (code: string) => device.createShaderModule({ code });
    const trace = module(PATH_TRACE);
    const denoise = module(DENOISE);
    const bloom = module(BLOOM);
    const present = module(PRESENT);
    this.tracePipe = device.createComputePipeline({
      layout: "auto",
      compute: { module: trace, entryPoint: "trace" },
    });
    this.denoisePipe = device.createComputePipeline({
      layout: "auto",
      compute: { module: denoise, entryPoint: "atrous" },
    });
    this.bloomDown = device.createComputePipeline({
      layout: "auto",
      compute: { module: bloom, entryPoint: "down" },
    });
    this.bloomX = device.createComputePipeline({
      layout: "auto",
      compute: { module: bloom, entryPoint: "blurX" },
    });
    this.bloomY = device.createComputePipeline({
      layout: "auto",
      compute: { module: bloom, entryPoint: "blurY" },
    });
    this.presentPipe = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: present, entryPoint: "vs" },
      fragment: { module: present, entryPoint: "fs", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
    });
    if (timed) {
      this.query = {
        set: device.createQuerySet({ type: "timestamp", count: 4 }),
        resolve: device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        }),
        read: device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        }),
        busy: false,
      };
    }
  }

  private storage(data: Float32Array<ArrayBufferLike>): GPUBuffer {
    const b = this.device.createBuffer({
      size: Math.max(16, data.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(b, 0, data as Float32Array<ArrayBuffer>);
    return b;
  }

  setCar(car: PackedCar): void {
    this.nodes?.destroy();
    this.geo?.destroy();
    this.shade?.destroy();
    this.nodes = this.storage(car.nodes);
    this.geo = this.storage(car.geo);
    this.shade = this.storage(car.shade);
    this.groups = null;
    this.reset();
  }

  setMaterials(packed: Float32Array): void {
    if (this.mats && this.mats.size === Math.max(16, packed.byteLength))
      this.device.queue.writeBuffer(this.mats, 0, packed as Float32Array<ArrayBuffer>);
    else {
      this.mats?.destroy();
      this.mats = this.storage(packed);
      this.groups = null;
    }
    this.reset();
  }

  setSky(map: SkyMap): void {
    this.sky?.destroy();
    this.sky = this.storage(map.texels);
    this.skySize = [map.width, map.height];
    this.sunRadiance = map.sun.radiance;
    this.sunDirection = map.sun.direction;
    this.groups = null;
    this.reset();
  }

  private sunRadiance: [number, number, number] = [0, 0, 0];
  private sunDirection: [number, number, number] = [0, 1, 0];
  private lighting: LightingPreset | null = null;
  private camera: OrbitCamera | null = null;

  setLighting(preset: LightingPreset): void {
    this.lighting = preset;
    this.reset();
  }

  setCamera(camera: OrbitCamera): void {
    this.camera = { ...camera, target: [...camera.target] };
    this.reset();
  }

  /** Throws away the samples so far; the next render starts a new picture. */
  reset(): void {
    this.dirty = true;
  }

  get ready(): boolean {
    return !!(
      this.nodes &&
      this.geo &&
      this.shade &&
      this.mats &&
      this.sky &&
      this.lighting &&
      this.camera
    );
  }

  get converged(): boolean {
    return this.sample >= this.maxSamples && !this.dirty;
  }

  resize(width: number, height: number): void {
    width = Math.max(8, Math.floor(width));
    height = Math.max(8, Math.floor(height));
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    const n = width * height;
    const sn = Math.ceil(width / 4) * Math.ceil(height / 4);
    for (const b of [this.accum, this.gbuf, this.lightA, this.lightB, this.small, this.tmp])
      b?.destroy();
    const make = (bytes: number) =>
      this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE });
    this.accum = make(n * 16);
    this.gbuf = make(n * 32);
    this.lightA = make(n * 16);
    this.lightB = make(n * 16);
    this.small = make(sn * 16);
    this.tmp = make(sn * 16);
    this.groups = null;
    this.reset();
  }

  private bindGroups() {
    if (this.groups) return this.groups;
    const d = this.device;
    const buf = (b: GPUBuffer | null) => ({ buffer: b! });
    const u = { buffer: this.uniform };
    const trace = d.createBindGroup({
      layout: this.tracePipe.getBindGroupLayout(0),
      entries: [
        u,
        buf(this.nodes),
        buf(this.geo),
        buf(this.shade),
        buf(this.mats),
        buf(this.sky),
        buf(this.accum),
        buf(this.gbuf),
      ].map((resource, binding) => ({ binding, resource })),
    });
    const denoise = this.steps.map((step, i) =>
      d.createBindGroup({
        layout: this.denoisePipe.getBindGroupLayout(0),
        entries: [
          u,
          buf(i % 2 === 0 ? this.lightB : this.lightA),
          buf(i % 2 === 0 ? this.lightA : this.lightB),
          buf(this.gbuf),
          buf(this.accum),
          { buffer: step },
        ].map((resource, binding) => ({ binding, resource })),
      }),
    );
    const bloomEntries = [u, buf(this.lightA), buf(this.small), buf(this.tmp), buf(this.gbuf)].map(
      (resource, binding) => ({ binding, resource }),
    );
    const bloomGroup = (p: GPUComputePipeline, used: number[]) =>
      d.createBindGroup({
        layout: p.getBindGroupLayout(0),
        entries: bloomEntries.filter((e) => used.includes(e.binding)),
      });
    const bloom: [GPUBindGroup, GPUBindGroup, GPUBindGroup] = [
      bloomGroup(this.bloomDown, [0, 1, 2, 4]),
      bloomGroup(this.bloomX, [0, 2, 3]),
      bloomGroup(this.bloomY, [0, 2, 3]),
    ];
    const present = d.createBindGroup({
      layout: this.presentPipe.getBindGroupLayout(0),
      entries: [u, buf(this.lightA), buf(this.gbuf), buf(this.small)].map((resource, binding) => ({
        binding,
        resource,
      })),
    });
    this.groups = { trace, denoise, bloom, present };
    return this.groups;
  }

  private writeUniforms(sample: number): void {
    const f = this.f32;
    const u = this.u32;
    const cam = this.camera!;
    const L = this.lighting!;
    const b = orbitBasis(cam);
    const fovRad = (cam.fov * Math.PI) / 180;
    // Lens: a 35 mm-equivalent focal length from the field of view, aperture from the f-number.
    const focal = 0.012 / Math.tan(fovRad / 2);
    const lensRadius = cam.fStop > 0 ? focal / cam.fStop / 2 : 0;
    f.set([...b.position, Math.tan(fovRad / 2)], 0);
    f.set([...b.forward, this.width / this.height], 4);
    f.set([...b.right, lensRadius], 8);
    f.set([...b.up, cam.distance], 12);
    u.set([this.width, this.height, sample, this.bounces], 16);
    const sunOn = L.sun ? 1 : 0;
    f.set([...this.sunDirection, Math.cos(SUN_RADIUS)], 20);
    f.set([...this.sunRadiance, sunOn ? SUN_SOLID_ANGLE : 0], 24);
    f.set([...L.ground.albedo, L.ground.roughness], 28);
    f.set([L.ground.kind, 1, this.lampsLit || L.lampsLit ? 1 : 0, 6e4], 32);
    f.set([exposureFromEv100(L.ev100), this.bloom, this.hdr ? 4 : 1, this.denoise], 36);
    u.set([L.rects.length, 0, 0, 0], 40);
    for (let i = 0; i < 4; i++) {
      const r = L.rects[i];
      const o = 44 + i * 16;
      if (!r) {
        f.fill(0, o, o + 16);
        continue;
      }
      f.set([...r.corner, 0, ...r.u, 0, ...r.v, 0, ...r.radiance, r.hidden ? 1 : 0], o);
    }
    u.set([this.skySize[0], this.skySize[1], 0, 0], 108);
    const domes = L.domes ?? [];
    // Extinction of the air at ground level: molecules at 550 nm plus the preset's dust.
    const extinction = L.sun ? 13.558e-6 + (L.haze ?? 2.6e-5) * 1.11 : 0;
    u.set(
      [
        this.seed,
        Math.min(4, domes.length),
        new Uint32Array(new Float32Array([extinction]).buffer)[0],
        0,
      ],
      112,
    );
    for (let i = 0; i < 4; i++) f.set(domes[i] ?? [0, 0, 0, 0], 116 + i * 4);
    this.device.queue.writeBuffer(this.uniform, 0, this.uniformData);
  }

  /**
   * Adds `samples` samples per pixel (fewer once converged) and shows the result.
   * Returns false when there was nothing new to draw.
   */
  render(samples = 1): boolean {
    if (!this.ready || this.width === 0) return false;
    const now = performance.now();
    if (this.lastFrame)
      this.stats.frameMs = this.stats.frameMs * 0.8 + (now - this.lastFrame) * 0.2;
    this.lastFrame = now;
    if (this.dirty) {
      this.sample = 0;
      this.dirty = false;
      this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    }
    if (this.sample >= this.maxSamples) return false;
    const g = this.bindGroups();
    const wx = Math.ceil(this.width / 8);
    const wy = Math.ceil(this.height / 8);
    const q = this.query && !this.query.busy ? this.query : null;
    const n = Math.min(samples, this.maxSamples - this.sample);
    for (let s = 0; s < n; s++) {
      this.writeUniforms(this.sample);
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass(
        q && s === 0
          ? {
              timestampWrites: {
                querySet: q.set,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1,
              },
            }
          : undefined,
      );
      pass.setPipeline(this.tracePipe);
      pass.setBindGroup(0, g.trace);
      pass.dispatchWorkgroups(wx, wy);
      pass.end();
      this.device.queue.submit([enc.finish()]);
      this.sample++;
    }
    this.stats.samples = this.sample;
    this.stats.width = this.width;
    this.stats.height = this.height;

    const enc = this.device.createCommandEncoder();
    const post = enc.beginComputePass(
      q ? { timestampWrites: { querySet: q.set, beginningOfPassWriteIndex: 2 } } : undefined,
    );
    const passes = this.denoise > 0 ? DENOISE_STEPS.length : 1;
    post.setPipeline(this.denoisePipe);
    for (let i = 0; i < passes; i++) {
      // An odd number of passes always ends in lightA.
      const k = passes === 1 ? 0 : i;
      post.setBindGroup(0, g.denoise[k]);
      post.dispatchWorkgroups(wx, wy);
    }
    const sx = Math.ceil(Math.ceil(this.width / 4) / 8);
    const sy = Math.ceil(Math.ceil(this.height / 4) / 8);
    post.setPipeline(this.bloomDown);
    post.setBindGroup(0, g.bloom[0]);
    post.dispatchWorkgroups(sx, sy);
    post.setPipeline(this.bloomX);
    post.setBindGroup(0, g.bloom[1]);
    post.dispatchWorkgroups(sx, sy);
    post.setPipeline(this.bloomY);
    post.setBindGroup(0, g.bloom[2]);
    post.dispatchWorkgroups(sx, sy);
    post.end();
    const view = this.context.getCurrentTexture().createView();
    const rp = enc.beginRenderPass({
      colorAttachments: [
        { view, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } },
      ],
      timestampWrites: q ? { querySet: q.set, endOfPassWriteIndex: 3 } : undefined,
    });
    rp.setPipeline(this.presentPipe);
    rp.setBindGroup(0, g.present);
    rp.draw(3);
    rp.end();
    if (q) {
      enc.resolveQuerySet(q.set, 0, 4, q.resolve, 0);
      enc.copyBufferToBuffer(q.resolve, 0, q.read, 0, 32);
    }
    this.device.queue.submit([enc.finish()]);
    if (q) {
      q.busy = true;
      q.read
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          const t = new BigInt64Array(q.read.getMappedRange().slice(0));
          q.read.unmap();
          q.busy = false;
          const traceMs = Number(t[1] - t[0]) / 1e6;
          const postMs = Number(t[3] - t[2]) / 1e6;
          if (traceMs > 0 && traceMs < 1e5)
            this.stats.sampleMs =
              this.stats.sampleMs === null ? traceMs : this.stats.sampleMs * 0.8 + traceMs * 0.2;
          if (postMs > 0 && postMs < 1e5)
            this.stats.postMs =
              this.stats.postMs === null ? postMs : this.stats.postMs * 0.8 + postMs * 0.2;
        })
        .catch(() => {
          q.busy = false;
        });
    }
    return true;
  }

  /** Resolves when the GPU has finished everything submitted so far. */
  idle(): Promise<void> {
    return this.device.queue.onSubmittedWorkDone();
  }

  destroy(): void {
    for (const b of [
      this.nodes,
      this.geo,
      this.shade,
      this.mats,
      this.sky,
      this.accum,
      this.gbuf,
      this.lightA,
      this.lightB,
      this.small,
      this.tmp,
      this.uniform,
      ...this.steps,
    ])
      b?.destroy();
    this.query?.set.destroy();
    // The canvas context is left configured: a new engine on the same canvas may already own it.
    this.device.destroy();
  }
}
