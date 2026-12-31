// Several fingers on a page, in any engine. This is emulation: no digitizer, no
// palm rejection and no browser gestures. Only a real phone can test those.
//
// `browser`: Chromium's own input pipeline, reached over its DevTools protocol.
//    The browser hit-tests the touches and makes trusted events from them.
// `events`: the PointerEvents a browser would send for those touches, made in the
//    page. They reach the game's handlers in every engine, but skip the browser's
//    hit-testing, its `touch-action` and its own pointer capture.
//
// Every call lists the fingers now on the glass, as { x, y, id }. An empty
// touchEnd or touchCancel lifts them all.
export async function fingers(page, how) {
  if (how === "browser") {
    const cdp = await page.context().newCDPSession(page);
    return (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  }
  await page.evaluate(standIn);
  return (type, ...points) =>
    page.evaluate(([kind, list]) => window.joyFingers(kind, list), [type, points]);
}

function standIn() {
  if (window.joyFingers) return;
  const FIRST = 7000; // Far from the numbers a browser gives its own pointers.
  const down = new Map();
  // A browser refuses to capture a pointer it did not make, so keep that for these.
  for (const [name, act] of Object.entries({
    setPointerCapture: (finger, to) => void (finger.holder = to),
    releasePointerCapture: (finger) => void (finger.holder = null),
    hasPointerCapture: (finger, to) => finger.holder === to,
  })) {
    const own = Element.prototype[name];
    Element.prototype[name] = function (id) {
      return down.has(id) ? act(down.get(id), this) : own.call(this, id);
    };
  }
  const send = (type, pointerId, { x, y, holder }) => {
    // A captured pointer stays with its element, wherever on the screen it goes.
    const to = holder?.isConnected ? holder : (document.elementFromPoint(x, y) ?? document.body);
    to.dispatchEvent(
      new PointerEvent(type, {
        pointerId,
        pointerType: "touch",
        isPrimary: pointerId === down.keys().next().value,
        clientX: x,
        clientY: y,
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerdown" || type === "pointermove" ? 1 : 0,
        bubbles: true,
        cancelable: type !== "pointercancel",
        composed: true,
      }),
    );
    return to;
  };
  window.joyFingers = (kind, points) => {
    if (kind === "touchEnd" || kind === "touchCancel") {
      const left = new Set(points.map(({ id }) => FIRST + id));
      for (const [id, finger] of [...down]) {
        if (left.has(id)) continue;
        const held = finger.holder;
        send(kind === "touchEnd" ? "pointerup" : "pointercancel", id, finger);
        if (held) send("lostpointercapture", id, finger);
        down.delete(id);
      }
      return;
    }
    for (const { x, y, id = 0 } of points) {
      const key = FIRST + id;
      const finger = down.get(key);
      if (!finger) {
        const added = { x, y, holder: null };
        down.set(key, added);
        const to = send("pointerdown", key, added);
        added.holder ??= to; // Touch is captured by what it lands on.
      } else if (finger.x !== x || finger.y !== y) {
        Object.assign(finger, { x, y });
        send("pointermove", key, finger);
      }
    }
  };
}
