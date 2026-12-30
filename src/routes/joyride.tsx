import { JoyrideFilms } from "@/components/joyride/JoyrideFilms";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { Joyride } from "@/components/joyride/Joyride";

export const Route = createFileRoute("/joyride")({
  head: () => ({
    meta: [
      { title: "Joyride · Pine Gap" },
      {
        name: "description",
        content:
          "Race the gold coupé, take down the patrol or beat the clock in Dome Rush. Drive a tuned Mustang on a fictional course beside Pine Gap’s historical skyline.",
      },
      { property: "og:title", content: "Joyride · Pine Gap" },
      { property: "og:image", content: "/assets/joyride/rush.webp" },
    ],
  }),
  component: JoyridePage,
});

function JoyridePage() {
  // Watching should also work without WebGL, keyboard capture or a running game.
  const search = useLocation({ select: (location) => location.searchStr });
  const params = new URLSearchParams(search);
  const watch = params.get("watch");
  const filmRace = params.get("challenge") === "rush";
  return watch ? (
    <JoyrideFilms watch={watch} />
  ) : (
    <Joyride key={filmRace ? "film" : "menu"} filmRace={filmRace} />
  );
}
