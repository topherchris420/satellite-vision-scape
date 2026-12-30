// One mono input per source, with independent direct, exterior, edge and cabin HRIRs.
// No promises, fetch, console or per-quantum allocation on the normal 128-frame path.
class JoyrideEars extends AudioWorkletProcessor {
  constructor({ processorOptions: { module, filters, air, taps, voices, fields } }) {
    super();
    this.kernel = new WebAssembly.Instance(module).exports;
    this.kernel.init(taps, sampleRate);
    if (
      this.kernel.fields() !== fields ||
      this.kernel.voices() !== voices ||
      this.kernel.airSize() !== air.length ||
      this.kernel.directions() * (2 * taps + 1) !== filters.length
    )
      throw new Error("Incompatible Joyride spatial kernel");
    const { memory, inputs, outputs, controls } = this.kernel;
    const floats = (ptr, size) => new Float32Array(memory.buffer, ptr, size);
    floats(this.kernel.filters(), filters.length).set(filters);
    floats(this.kernel.atmosphere(), air.length).set(air);
    this.fields = fields;
    this.sources = Array.from({ length: voices }, (_, i) => floats(inputs() + 512 * i, 128));
    this.output = [floats(outputs(), 128), floats(outputs() + 512, 128)];
    this.params = floats(controls(), voices * fields);
    this.dirty = false;
    this.alive = true;
    let first = true;
    this.port.onmessage = ({ data }) => {
      if (!data) {
        this.alive = false;
        return;
      }
      this.params.set(data);
      this.dirty = true;
      if (first) {
        first = false;
        this.port.postMessage("ready");
      }
    };
  }
  process(inputs, outputs) {
    if (!this.alive) return false;
    const pair = outputs[0];
    for (let pos = 0; pos < pair[0].length; pos += 128) {
      const n = Math.min(128, pair[0].length - pos);
      for (let i = 0; i < this.sources.length; i++) {
        if (!this.params[this.fields * i]) continue;
        const input = inputs[i][0];
        const source = this.sources[i];
        if (!input) source.fill(0);
        else if (input.length === 128) source.set(input);
        else for (let j = 0; j < n; j++) source[j] = input[pos + j];
      }
      this.kernel.mix(n, this.dirty ? 1 : 0);
      this.dirty = false;
      for (let ear = 0; ear < 2; ear++) {
        if (n === 128) pair[ear].set(this.output[ear], pos);
        else for (let j = 0; j < n; j++) pair[ear][pos + j] = this.output[ear][j];
      }
    }
    return true;
  }
}
registerProcessor("joyride-ears", JoyrideEars);
