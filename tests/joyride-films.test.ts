import { describe, expect, test } from "bun:test";
import install from "../src/server/joyride-films";

const film = "http://localhost/assets/pine-gap-joyride-dome-rush-a_12.mp4";
const etag = '"abc"';
const modified = "Thu, 01 Jan 1970 00:00:01 GMT";
function server() {
  const app = {
    fetch: (req: Request) =>
      new Response(req.method === "HEAD" ? null : "0123456789", {
        headers: {
          "content-length": "10",
          "content-type": "video/mp4",
          "last-modified": modified,
          etag,
        },
      }),
  } as Parameters<typeof install>[0];
  install(app);
  return (range: string, init: RequestInit = {}, url = film) =>
    app.fetch(new Request(url, { ...init, headers: { range, ...init.headers } }));
}

describe("Joyride preview film ranges", () => {
  const get = server();
  for (const [range, expected, span] of [
    ["0-", "0123456789", "0-9"],
    ["2-5", "2345", "2-5"],
    ["7-", "789", "7-9"],
    ["9-999", "9", "9-9"],
    ["-4", "6789", "6-9"],
    ["-999", "0123456789", "0-9"],
  ]) {
    test("serves bytes=" + range, async () => {
      const res = await get("bytes=" + range);
      expect(res.status).toBe(206);
      expect(res.headers.get("content-range")).toBe("bytes " + span + "/10");
      expect(res.headers.get("content-length")).toBe(String(expected.length));
      expect(res.headers.get("etag")).toBe(etag);
      expect(await res.text()).toBe(expected);
    });
  }

  test("unsatisfiable ranges advertise the actual size", async () => {
    for (const range of ["10-", "9-1", "-0"]) {
      const res = await get("bytes=" + range);
      expect(res.status).toBe(416);
      expect(res.headers.get("content-range")).toBe("bytes */10");
      expect(await res.text()).toBe("");
    }
  });

  test("respects validators and leaves other requests alone", async () => {
    for (const validator of [etag, modified, '"changed"']) {
      const res = await get("bytes=0-1", { headers: { "if-range": validator } });
      expect(res.status).toBe(validator === '"changed"' ? 200 : 206);
    }
    const head = await get("bytes=1-", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("accept-ranges")).toBe("bytes");
    expect(await head.text()).toBe("");
    for (const range of ["", "bytes=0-1,6-8", "bytes=-", "rows=0-1"]) {
      expect(await (await get(range)).text()).toBe("0123456789");
    }
    const other = await get("bytes=1-", {}, film.replace("pine-gap-joyride", "other"));
    expect(other.status).toBe(200);
    expect(other.headers.has("accept-ranges")).toBe(false);
  });
});
