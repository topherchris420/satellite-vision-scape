import { pattern } from "./drops";

// Transfer the six mono arrays once, then the caller releases the worker.
const tracks = Array.from({ length: 6 }, (_, i) => pattern(i));
self.postMessage(tracks, { transfer: tracks.map((t) => t.buffer) });
