import { createFileRoute } from "@tanstack/react-router";
import { Joyride } from "@/components/joyride/Joyride";

export const Route = createFileRoute("/joyride")({
  head: () => ({
    meta: [
      { title: "Joyride · Pine Gap" },
      {
        name: "description",
        content:
          "Take the white Mustang on a fictional dusk chase. Drift to earn nitrous, jump police roadblocks and beat the lockdown.",
      },
      { property: "og:title", content: "Joyride · Pine Gap" },
      { property: "og:image", content: "/joyride.jpg" },
    ],
  }),
  component: Joyride,
});
