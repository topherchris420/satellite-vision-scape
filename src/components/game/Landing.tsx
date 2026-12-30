import { JoyrideFilmLinks } from "@/components/joyride/JoyrideFilms";
import { useState, type ReactNode } from "react";
import { ChevronDown, Compass, Flag, Footprints, MoonStar } from "lucide-react";
import { createRaceTarget } from "@/game/freeroam/RaceTracker";
import { readBest } from "@/lib/freeroam-ui";
import { CHAPTER_HREF, CITY_BRIEFING_HREF, DAILY_BREAD_BRIEFING_HREF, PROVING_HREF } from "@/lib/chapters";
import { formatRaceTime, parseRaceLink } from "@/lib/freeroam/race";

/**
 * The first thing a visitor sees once the site has loaded: one thing to do, the
 * number to beat, and everything else one click further in. The time on this
 * card is read from the committed trace (see `scripts/build-race-target.ts`).
 */

function Option({
  icon,
  title,
  detail,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl border border-white/10 bg-white/[.03] px-3.5 py-3 text-left transition hover:border-white/25 hover:bg-white/[.07]"
    >
      <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-white/85">
        {icon} {title}
      </span>
      <span className="mt-1 block font-sans text-[11px] leading-snug text-white/50">{detail}</span>
    </button>
  );
}

export function Landing({
  isMobile,
  returning,
  hasDailyBread = false,
  hasCityDossier = false,
  onRace,
  onDrive,
  onWalk,
  onSurvey,
  onAfterHours,
  children,
}: {
  isMobile: boolean;
  returning: boolean;
  hasDailyBread?: boolean;
  hasCityDossier?: boolean;
  onRace: () => void;
  /** Straight to the driver's door of the white Mustang. */
  onDrive: () => void;
  onWalk: () => void;
  onSurvey: () => void;
  onAfterHours: () => void;
  /** Every other way in: all challenges, Jev playing live, traces, characters, the full controls. */
  children: ReactNode;
}) {
  const [target] = useState(createRaceTarget);
  const [best] = useState(() => readBest(target.id));
  const [claimed] = useState(() => parseRaceLink(window.location.search)?.sharedS ?? null);
  // A link asking for a particular controller came for the agent controls that live in here.
  const [openMore] = useState(() => new URLSearchParams(window.location.search).has("controller"));

  return (
    <>
      <div className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.26em] text-sky-300">
        <Flag size={11} /> Pine Gap · an AI&apos;s recorded run
      </div>
      <h1 className="mt-2 font-sans text-4xl font-light tracking-[-.04em] sm:text-5xl">Beat the AI&apos;s time.</h1>
      <p className="mt-3 max-w-xl font-sans text-[13px] leading-relaxed text-white/65">
        Jev is an AI agent that plays this game with the same avatar, vehicles and rules you have. Take a vehicle,
        reach the checkpoint and shake the site&apos;s response, on the same seed, with its recorded run beside you.
      </p>

      {hasCityDossier ? (
        <a href={CITY_BRIEFING_HREF} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-teal-200/35 bg-teal-950/75 px-4 text-xs font-bold text-teal-100 hover:bg-teal-900">
          Open San Fierro field briefing
        </a>
      ) : hasDailyBread && (
        <a href={DAILY_BREAD_BRIEFING_HREF} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-teal-200/35 bg-teal-950/75 px-4 text-xs font-bold text-teal-100 hover:bg-teal-900">
          Open Daily Bread field briefing
        </a>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-x-7 gap-y-4">
        <button
          onClick={onRace}
          autoFocus
          className="flex items-center gap-2.5 rounded-xl bg-sky-400 px-7 py-4 text-[12px] font-bold uppercase tracking-[.2em] text-[#04121c] ring-1 ring-sky-100/50 transition hover:bg-sky-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
        >
          <Flag size={15} /> Race Jev
        </button>
        <div>
          <div className="text-[9px] font-bold uppercase tracking-[.2em] text-white/40">Time to beat</div>
          <div className="font-mono text-2xl tabular-nums text-white">{formatRaceTime(target.elapsedS)}</div>
        </div>
        {best !== null && (
          <div>
            <div className="text-[9px] font-bold uppercase tracking-[.2em] text-white/40">Your best</div>
            <div className="font-mono text-2xl tabular-nums text-emerald-300">{formatRaceTime(best)}</div>
          </div>
        )}
        {claimed !== null && (
          <div title="A time carried in the link you followed. Nothing checks it.">
            <div className="text-[9px] font-bold uppercase tracking-[.2em] text-white/40">Your link claims</div>
            <div className="font-mono text-2xl tabular-nums text-amber-200">{formatRaceTime(claimed)}</div>
          </div>
        )}
      </div>
      <p className="mt-2 font-sans text-[10px] text-white/40">
        {isMobile ? "Thumbs to drive and look." : "WASD to move · F to take a vehicle · Esc frees the mouse."} No account or
        key needed; the ghost is a recording.
      </p>

      <a
        href="/joyride"
        className="group relative mt-5 flex min-h-24 items-center overflow-hidden rounded-xl border border-pink-300/35 bg-[#100c27] px-5 py-4 hover:border-pink-300 focus-visible:outline focus-visible:outline-pink-300"
      >
        <img src="/assets/joyride/rush.webp" alt="" className="absolute inset-y-0 right-0 h-full w-2/3 object-cover object-[80%_50%]" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#100c27] via-[#100c27]/80 to-transparent" />
        <div className="relative">
          <span className="text-[10px] font-bold uppercase tracking-[.2em] text-[#ddff40]">Arcade · Police chase</span>
          <div className="text-3xl font-black italic tracking-tight text-white">Joyride <span className="text-pink-400">→</span></div>
          <div className="mt-1 text-xs text-white/80">Ram the patrol, race the gold coupé or beat the clock in Dome Rush.</div>
        </div>
      </a>
      <JoyrideFilmLinks />

      <div className="relative mt-5 overflow-hidden rounded-xl border border-white/15 bg-[#1a0f0b]">
        <button
          onClick={onDrive}
          className="group flex w-full flex-col text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white sm:min-h-40 sm:flex-row"
        >
          <span className="order-2 flex flex-1 flex-col justify-center p-4 sm:order-1 sm:pr-2">
            <span className="font-sans text-2xl font-light tracking-[-.03em] text-white">Drive the Mustang</span>
            <span className="mt-1.5 font-sans text-[12px] leading-relaxed text-white/65">
              Straight to the driver&apos;s door of a white convertible with a red cabin. The road is yours, and if you
              hit something the bodywork bends.
            </span>
            <span className="mt-3 inline-flex min-h-10 w-fit items-center rounded-lg bg-white px-4 font-sans text-[13px] font-semibold text-[#1a0f0b] transition group-hover:bg-red-100">
              Take the wheel
            </span>
          </span>
          <img
            src="/mustang-drive.jpg"
            alt="The white Mustang convertible on the site road, with a radome behind it"
            width={960}
            height={540}
            className="order-1 h-36 w-full object-cover sm:order-2 sm:h-auto sm:w-[52%] sm:[mask-image:linear-gradient(90deg,transparent,#000_22%)]"
          />
        </button>
        <a
          href="/mustang"
          className="absolute right-2 top-2 rounded-md bg-black/55 px-2.5 py-1.5 font-sans text-[11px] text-white/85 backdrop-blur transition hover:bg-black/80 hover:text-white"
        >
          See it in the studio
        </a>
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <Option
          icon={<MoonStar size={12} className="text-[#7fd6d0]" />}
          title={returning ? "Continue After Hours" : "After Hours"}
          detail="An invented night shift: a coffee run, a radio, and something on 420."
          onClick={onAfterHours}
        />
        <Option
          icon={<Footprints size={12} className="text-amber-200" />}
          title="Walk the site"
          detail="On foot or at the wheel, in your own time, with no objective."
          onClick={onWalk}
        />
        <Option
          icon={<Compass size={12} className="text-white/70" />}
          title="Survey from above"
          detail="Orbit the reconstruction and read what each building is."
          onClick={onSurvey}
        />
      </div>

      <div className="mt-2 grid gap-2 font-sans text-[11px] leading-snug text-amber-100/70 sm:grid-cols-2">
        <a
          href={CHAPTER_HREF["san-fierro"]}
          className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-3.5 py-3 transition hover:bg-amber-300/20"
        >
          <strong className="block text-[13px] text-amber-100">San Fierro, the story</strong>
          The chapter before this one: a city, its streets and its side jobs.
        </a>
        <a
          href={PROVING_HREF}
          className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-3.5 py-3 transition hover:bg-amber-300/20"
        >
          <strong className="block text-[13px] text-amber-100">Proving Ground</strong>
          A coastal drive, crash tests and a pursuit.
        </a>
      </div>
      <details className="group mt-4" open={openMore}>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.16em] text-white/55 transition hover:text-white [&::-webkit-details-marker]:hidden">
          <ChevronDown size={12} className="transition group-open:rotate-180" /> More ways to play: all challenges, let Jev
          play live, replays, controls
        </summary>
        <div className="mt-1">{children}</div>
      </details>

      <p className="mt-5 border-t border-white/10 pt-3 font-sans text-[10px] leading-relaxed text-white/35">
        A fictionalised interpretation built from publicly observable exterior features. No interiors or operational
        detail.
      </p>
    </>
  );
}
