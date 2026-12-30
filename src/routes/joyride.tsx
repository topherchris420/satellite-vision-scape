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
          "Wreck the patrol on a fictional desert road beside the domes of Pine Gap. Chain takedowns, build your Mustang in the garage and beat the lockdown.",
      },
      { property: "og:title", content: "Joyride · Pine Gap" },
      { property: "og:image", content: "/joyride.jpg" },
    ],
  }),
  component: JoyridePage,
});

function JoyridePage() {
  // Watching should also work without WebGL, keyboard capture or a running game.
  const search = useLocation({ select: (location) => location.searchStr });
  const watch = new URLSearchParams(search).get("watch");
  return watch ? <JoyrideFilms watch={watch} /> : <Joyride />;
}
