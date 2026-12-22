import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

const MustangStudio = lazy(() =>
  import("@/components/mustang/MustangStudio").then((m) => ({ default: m.MustangStudio })),
);

export const Route = createFileRoute("/mustang")({
  head: () => ({
    meta: [
      { title: "Mustang LX 5.0 · path traced in the browser" },
      {
        name: "description",
        content:
          "The Fox-body Mustang from Pine Gap, path traced on your GPU with a physical sky, bounced light and high dynamic range output. No plug-ins, no downloads.",
      },
      { property: "og:title", content: "Mustang LX 5.0, path traced in the browser" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: MustangPage,
});

function MustangPage() {
  // The studio needs the GPU and a worker: it only ever runs in the browser.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000" }}>
      {mounted && (
        <Suspense fallback={null}>
          <MustangStudio />
        </Suspense>
      )}
    </div>
  );
}
