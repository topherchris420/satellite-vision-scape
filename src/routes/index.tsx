import { lazy, Suspense, useEffect, useState } from "react";
import { SanFierro } from "@/components/game/SanFierro";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { SiteScene } from "@/components/site/SiteScene";

const ProvingGround = lazy(() => import("@/components/game/ProvingGround"));

const BakeryCity = lazy(() => import("@/components/game/BakeryCity").then(m => ({ default: m.BakeryCity })));

const CityCampaign = lazy(() => import("@/components/game/CityCampaign").then(m => ({ default: m.CityCampaign })));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Pine Gap: take the Mustang, beat the AI's time" },
      {
        name: "description",
        content:
          "Drive a Mustang through a playable 3D reconstruction of Pine Gap and race an AI agent's recorded run, in your browser, with no account or key. Then watch what the agent actually did.",
      },
      { property: "og:title", content: "Take the Mustang. Beat the AI's time." },
      {
        property: "og:description",
        content:
          "A browser game in a reconstruction of Pine Gap. Drive a white Mustang through the desert, or race an AI agent's recorded run on the same seed, with the same controls.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const search = useLocation({ select: (location) => location.searchStr });
  const params = new URLSearchParams(search);
  const sanFierro = params.get("chapter") === "san-fierro";
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (sanFierro && mounted && params.get("mode") === "proving-ground")
    return <Suspense fallback={<main>Opening the Bayview proving ground…</main>}><ProvingGround /></Suspense>;
  if (sanFierro && mounted && params.get("mission") === "bakery")
    return <Suspense fallback={<main>Opening the waterfront...</main>}><BakeryCity /></Suspense>;
  if (sanFierro && mounted && params.get("story") === "full")
    return <Suspense fallback={<main>Opening Vers3Dynamics HQ...</main>}><CityCampaign /></Suspense>;
  if (sanFierro) return mounted ? <SanFierro /> : <main className="min-h-screen bg-black p-8 text-white">Loading San Fierro…</main>;
  return <SiteScene fieldEntry={params.get("briefing")} />;
}
