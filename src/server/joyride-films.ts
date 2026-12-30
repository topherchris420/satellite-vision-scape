import { definePlugin } from "nitro";

// Nitro's Node static handler returns the whole MP4 even for a byte-range
// request. Browsers then clamp seeks to the start. Keep Nitro responsible for
// all asset lookup, validators and errors, and slice just its film responses.
const film = /^\/assets\/pine-gap-joyride-[\w-]+\.mp4$/;

async function seek(request: Request, response: Response) {
  const headers = response.headers;
  const size = Number(headers.get("content-length"));
  if (
    response.status !== 200 ||
    headers.get("content-type") !== "video/mp4" ||
    headers.has("content-encoding") ||
    headers.has("accept-ranges") ||
    !Number.isSafeInteger(size) ||
    size <= 0
  )
    return response;

  headers.set("accept-ranges", "bytes");
  const match = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get("range") ?? "");
  if (request.method === "HEAD" || !match || (!match[1] && !match[2])) return response;
  const validator = request.headers.get("if-range");
  if (
    validator !== null &&
    validator !== headers.get("etag") &&
    validator !== headers.get("last-modified")
  ) {
    return response;
  }

  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end) {
    headers.set("content-range", `bytes */${size}`);
    headers.set("content-length", "0");
    await response.body?.cancel();
    return new Response(null, { status: 416, headers });
  }

  const length = end - start + 1;
  const body =
    length === size ? response.body : new Uint8Array(await response.arrayBuffer(), start, length);
  headers.set("content-range", `bytes ${start}-${end}/${size}`);
  headers.set("content-length", String(length));
  return new Response(body, { status: 206, headers });
}

export default definePlugin((app) => {
  const serve = app.fetch;
  app.fetch = (request) => {
    const response = serve(request);
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      film.test(new URL(request.url).pathname)
    ) {
      return Promise.resolve(response).then((res) => seek(request, res));
    }
    return response;
  };
});
