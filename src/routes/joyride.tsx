import { JoyrideFilms } from "@/components/joyride/JoyrideFilms";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { Joyride } from "@/components/joyride/Joyride";
import { MARK } from "@/game/joyride/challenge";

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
  // A friend's run travels after the #, which never reaches a server.
  const hash = useLocation({ select: (location) => location.hash });
  const params = new URLSearchParams(search);
  const watch = params.get("watch");
  const inspect = params.get("inspect") === "rush";
  const film = inspect || params.get("challenge") === "rush";
  const mark = MARK.slice(1);
  const code = hash.startsWith(mark) ? hash.slice(mark.length) : null;
  return watch ? (
    <JoyrideFilms watch={watch} />
  ) : (
    <Joyride
      key={inspect ? "inspect" : film ? "film" : (code ?? "menu")}
      inspect={inspect}
      film={film}
      code={film ? null : code}
    />
  );
}
