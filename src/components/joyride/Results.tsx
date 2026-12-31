import { useEffect, useRef, useState } from "react";
import { Check, Send } from "lucide-react";
import { MARK, packChallenge, type Challenge } from "@/game/joyride/challenge";
import { medalsFor, type ChallengeId } from "@/game/joyride/challenges";
import { closest, onOffer, tally, type Book, type Offer } from "@/game/joyride/contracts";
import type { Grid } from "@/game/joyride/grid";
import type { JoyrideState } from "@/game/joyride/model";
import { RULES } from "@/game/joyride/rules";
import { difference, eventName } from "./wording";

export interface Outcome {
  run: JoyrideState;
  /** The race it was, if it was one that is set up for you. */
  grid: Grid | null;
  /** Which race this was, to know whether the next one is the same. */
  race: string;
  /** Whether it could beat a time of yours: on a board or in today's daily run. */
  timed: boolean;
  /** Whether it was in a car built to something you do not own. */
  lent: boolean;
  /** The fastest escape before this one, if there was one. */
  previous: number;
  fresh: ChallengeId[];
  /** Money made in the race, then from contracts. */
  paid: number;
  bonus: number;
  done: Offer[];
  /** An escape, ready to send to a friend. */
  send: Challenge | null;
}

const count = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
const cash = (n: number) => "$" + n.toLocaleString("en-US");

/** What happened, in numbers. The difference to your last best is printed, not judged. */
function duelFinish(run: JoyrideState) {
  const metres = Math.abs(run.police[0].s - run.car.s);
  const margin = metres < 0.5 ? "less than a metre" : Math.round(metres) + " m";
  return run.status === "escaped"
    ? "You beat the gold coupé by " + margin + "."
    : "The gold coupé won by " + margin + ". Try a side ram as it draws level.";
}

function reason(run: JoyrideState, grid: Grid | null) {
  const game = run.takedown;
  if (run.status === "outrun" || (run.status === "escaped" && game?.duel)) return duelFinish(run);
  if (run.status === "busted")
    return "They boxed you in. Take the open side, or use nitrous to break through.";
  if (run.status === "timeout")
    return game?.rush
      ? "Time ran out. Hit a cruiser as its warning flashes to earn four seconds."
      : "Time ran out. Save a boost for the straights.";
  if (run.status === "wrecked") {
    if (!game)
      return "Air One finished the car. Leave the red marker as soon as it stops following you.";
    return grid
      ? "The car has taken all it can. Save a ram for when a cruiser flashes its warning."
      : "The car has taken all it can. Armour from the garage buys more hits.";
  }
  return "You beat the lockdown with " + (run.limit - run.elapsed).toFixed(1) + " s left.";
}

/** What happened and what to try next, before any of the detail. */
export function Headline({ outcome, book }: { outcome: Outcome; book: Book }) {
  const { run, grid, previous, paid, bonus, done, timed, lent } = outcome;
  const game = run.takedown;
  const escaped = run.status === "escaped";
  const next = lent ? null : closest(onOffer(book), run);
  const best = grid?.kind === "daily" ? "Today’s best" : "Your best";
  return (
    <div className="joy-summary">
      <p>{reason(run, grid)}</p>
      <div>
        <b>{run.elapsed.toFixed(2)} s</b>{" "}
        {game ? count(game.log.length, "takedown", "takedowns") : run.jumps + "/3 jumps"} ·{" "}
        {Math.floor(run.score).toLocaleString("en-US")} pts
      </div>
      <ul className="joy-next">
        {timed && previous > 0 && (
          <li>
            <span>{escaped ? best + " was" : best}</span>
            <b>
              {previous.toFixed(2)} s
              {escaped && <em> {difference(run.elapsed - previous, 2)} s</em>}
            </b>
          </li>
        )}
        {timed && !previous && escaped && (
          <li>
            <span>First escape here</span>
            <b>{run.elapsed.toFixed(2)} s to beat</b>
          </li>
        )}
        {lent ? (
          <li>
            <span>Borrowed upgrades</span>
            <b>No pay, no record</b>
          </li>
        ) : (
          paid + bonus > 0 && (
            <li>
              <span>{bonus ? "Earned, with contracts" : "Earned"}</span>
              <b>{cash(paid + bonus)}</b>
            </li>
          )
        )}
        {done.map((offer) => (
          <li key={offer.id} className="joy-done">
            <span>
              <Check size={14} aria-hidden /> {offer.goal}
            </span>
            <b>+{cash(offer.pay)}</b>
          </li>
        ))}
        {next && (
          <li>
            <span>Next: {next.goal}</span>
            <b>{tally(next, run) || cash(next.pay)}</b>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Everything else the run counted. */
export function Statistics({ outcome: { run } }: { outcome: Outcome }) {
  const game = run.takedown;
  return (
    <div className="joy-summary joy-statistics">
      <h2>The whole run</h2>
      {game && (
        <p>
          Best chain {game.bestChain} · Near misses {game.nearMisses} · Oncoming{" "}
          {Math.floor(game.oncoming)} m · Crashes {game.crashes}
          {game.rush && <> · Dome Rush +{run.limit - RULES[run.mode].rush} s</>}
          {game.duel && (
            <>
              {" "}
              ·{" "}
              {count(
                game.log.filter((event) => event.rival).length,
                "rival takedown",
                "rival takedowns",
              )}
            </>
          )}
          {game.collisions > 0 && (
            <>
              <br />
              {count(game.collisions, "wreck collision", "wreck collisions")} · Hardest hit{" "}
              {Math.round(game.biggestHit / 1000).toLocaleString("en-US")} kJ
            </>
          )}
        </p>
      )}
      <p>
        Best jump {Math.round(run.bestJump)} m · Longest drift {Math.floor(run.longestDrift)} m ·{" "}
        {Math.floor(run.driftPoints).toLocaleString("en-US")} drift pts
        <br />
        {!game && `Rams dodged ${run.dodges} · Blocks broken ${run.breaks} · `}Bodywork{" "}
        {Math.round((1 - run.damage) * 100)}%
        {run.heli && (
          <>
            <br />
            Missiles dodged {run.evaded} · Direct hits {run.struck}
          </>
        )}
      </p>
    </div>
  );
}

export function Medals({
  outcome: { run, fresh },
  medals,
}: {
  outcome: Outcome;
  medals: ChallengeId[];
}) {
  return (
    <ul className="joy-medals" aria-label="Medals">
      {medalsFor(!!run.takedown).map((c) => {
        const won = medals.includes(c.id);
        return (
          <li key={c.id} className={won ? "joy-won" : ""}>
            <i aria-hidden="true">{won ? "★" : "☆"}</i>
            <span>
              {c.name}
              {fresh.includes(c.id) && <em> New</em>}
              <small>
                {c.goal(run.mode)}
                <span className="sr-only">{won ? ", earned" : ", not earned yet"}</span>
              </small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Hands this run to a friend: the share sheet on a phone, the clipboard elsewhere,
 * and the link itself to copy by hand where neither is allowed.
 */
export function ShareRun({ race, touch }: { race: Challenge; touch: boolean }) {
  // Packed ahead of the press, because a browser only shares straight after one.
  const [link, setLink] = useState<string | null>(null);
  const [state, setState] = useState<"ready" | "copied" | "byHand" | "failed">("ready");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let alive = true;
    packChallenge(race).then(
      (code) => alive && setLink(location.origin + location.pathname + code),
      () => alive && setState("failed"),
    );
    return () => {
      alive = false;
    };
  }, [race]);
  useEffect(() => {
    if (state === "byHand") field.current?.select();
  }, [state]);
  if (state === "failed") return null;

  async function send() {
    if (!link) return;
    const text = `Race my ghost: ${eventName(race.event)} in ${race.time.toFixed(2)} s.`;
    if (touch && navigator.share) {
      try {
        return await navigator.share({ title: "Joyride", text, url: link });
      } catch (error) {
        // Closing the sheet is an answer. Anything else falls through to copying.
        if ((error as DOMException).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setState("copied");
    } catch {
      setState("byHand");
    }
  }
  return (
    <>
      <button
        className="joy-restart"
        disabled={!link}
        onClick={() => void send()}
        title={`The link holds this run, its upgrades and the plate ${race.name || "on the car"}`}
      >
        <Send size={16} /> {state === "copied" ? "Link copied" : "Challenge a friend"}
      </button>
      <span className="sr-only" role="status">
        {state === "copied" ? "Challenge link copied" : ""}
      </span>
      {state === "byHand" && (
        <input
          ref={field}
          className="joy-link"
          type="text"
          readOnly
          aria-label="Challenge link"
          value={link ?? MARK}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </>
  );
}
