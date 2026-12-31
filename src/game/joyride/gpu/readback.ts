/// <reference types="@webgpu/types" />
/** WebGPU copy rows are 256-byte aligned. The encoder and PNG canvas
 * expect tightly packed, red-first pixels even on a blue-first adapter. */
export function unpackPixels(
  source: Uint8Array,
  pitch: number,
  bgra: boolean,
  { width, height, data }: Pick<ImageData, "width" | "height" | "data">,
) {
  const row = width * 4;
  for (let y = 0; y < height; y++) data.set(source.subarray(y * pitch, y * pitch + row), y * row);
  if (!bgra) return;
  for (let i = 0; i < data.length; i += 4) {
    const red = data[i + 2];
    data[i + 2] = data[i];
    data[i] = red;
  }
}

/** Queue the transfer before the swap-chain texture is presented. Some
 * drivers expose a blank surface to drawImage/toBlob after presentation.
 */
export async function snapshot(device: GPUDevice, texture: GPUTexture, previous?: ImageData) {
  const { width, height, format } = texture;
  const pitch = Math.ceil((width * 4) / 256) * 256;
  const copy = device.createBuffer({
    label: "Replay capture",
    size: pitch * height,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  try {
    const cmd = device.createCommandEncoder();
    cmd.copyTextureToBuffer({ texture }, { buffer: copy, bytesPerRow: pitch }, [width, height]);
    device.queue.submit([cmd.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const image =
      previous?.width === width && previous.height === height
        ? previous
        : new ImageData(width, height);
    unpackPixels(new Uint8Array(copy.getMappedRange()), pitch, format === "bgra8unorm", image);
    return image;
  } finally {
    copy.destroy();
  }
}
