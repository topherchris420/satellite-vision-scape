import { CityPlay } from "./CityPlay";
import { CityMissionHUD } from "./CityMissionHUD";
import { CityStoryLayer } from "@/game/campaign/CityStoryLayer";
import { BAKERY_KEY } from "@/game/campaign/bakery";
import { quietStreets } from "@/lib/chapters";

export function BakeryCity() {
  return (
    <CityPlay
      label="Bakery delivery mission"
      streets={!quietStreets()}
      makeMission={(game, storage, life) =>
        new CityStoryLayer(game, storage, storage ? navigator.locks : undefined, life ?? undefined)
      }
      modal={(mission) =>
        ["briefing", "receipt", "report", "filed", "failed"].includes(mission.phase)
      }
      onStorage={(mission, key) => {
        if (key === BAKERY_KEY) mission.syncSavedProgress();
      }}
      bakery={(mission) => mission.arrived}
      renderHUD={(props) => <CityMissionHUD {...props} />}
    />
  );
}
