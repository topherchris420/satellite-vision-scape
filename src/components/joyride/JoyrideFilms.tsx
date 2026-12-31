import { useState } from "react";
import { ArrowLeft, ArrowUpRight, Play, ScanLine } from "lucide-react";
import rush from "../../../docs/media/pine-gap-joyride-dome-rush.mp4?url";
import rushPoster from "../../../docs/media/pine-gap-joyride-dome-rush.jpg?url";
import cinematic from "../../../docs/media/pine-gap-joyride.mp4?url";
import gameplay from "../../../docs/media/pine-gap-joyride-gameplay.mp4?url";
import gameplayPoster from "../../../docs/media/pine-gap-joyride-gameplay.jpg?url";
import full from "../../../docs/media/pine-gap-joyride-full-run.mp4?url";
import fullPoster from "../../../docs/media/pine-gap-joyride-full-run.jpg?url";
import "./films.css";

// Vite emits the same recordings used in the README. No off-site player or second set of masters.
const films = [
  {
    id: "rush",
    title: "Dome Rush",
    label: "Rush",
    duration: "0:23",
    src: rush,
    poster: rushPoster,
    note: "Ten takedowns, two crashes and a seven-hit chain. This scripted run uses WebGPU and the in-game cameras. Listen through headphones for the gear changes, torn suspension and tyres hitting the road. Contains flashing lights.",
  },
  {
    id: "cinematic",
    title: "Cinematic",
    label: "Cinematic",
    duration: "0:24",
    src: cinematic,
    poster: "/joyride.jpg",
    note: "A 1080p remaster of the staged film that inspired Joyride. Two cruisers close in on the Mustang at sunset.",
  },
  {
    id: "gameplay",
    title: "Gameplay trailer",
    label: "Trailer",
    duration: "0:40",
    src: gameplay,
    poster: gameplayPoster,
    note: "The remastered trailer adds new camera angles to a scripted chase, captured frame by frame with the original HUD and game audio.",
  },
  {
    id: "full",
    title: "Full run",
    label: "Full run",
    duration: "0:57",
    src: full,
    poster: fullPoster,
    note: "The same remastered chase, uncut, with the in-game cameras and HUD. The scripted drive ends after 54.93 seconds with three jumps and 16,781 points.",
  },
];

export function JoyrideFilmLinks() {
  return (
    <nav className="jr-film-links" aria-label="Watch Joyride">
      {films.map((film) => (
        <a
          key={film.id}
          href={`/joyride?watch=${film.id}`}
          aria-label={`Watch ${film.title}, ${film.duration}`}
        >
          <Play size={13} fill="currentColor" aria-hidden />
          {film.label}
          <small>{film.duration}</small>
        </a>
      ))}
    </nav>
  );
}

type Film = (typeof films)[number];

function Screening({ film }: { film: Film }) {
  const [player, setPlayer] = useState<HTMLVideoElement | null>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <section className="jr-screen" aria-label={film.title}>
      <div className="jr-picture">
        <video
          ref={setPlayer}
          aria-label={`Joyride · ${film.title}`}
          src={film.src}
          poster={film.poster}
          controls
          playsInline
          preload="none"
          onPlay={() => setStarted(true)}
          onError={() => setFailed(true)}
        />
        {!started && !failed && (
          <button
            type="button"
            disabled={!player}
            aria-label={`Play ${film.title}`}
            onClick={() => {
              if (!player) return;
              player.focus();
              // Leave native controls available if the browser declines scripted playback.
              void player.play().catch(() => setStarted(true));
            }}
          >
            <Play fill="currentColor" size={28} aria-hidden />
          </button>
        )}
      </div>
      <div className="jr-caption">
        <h2>{film.title}</h2>
        <a href={film.src}>Open MP4 <ArrowUpRight size={15} aria-hidden /></a>
      </div>
      {failed && <p role="alert">Playback failed. Try opening the MP4 directly.</p>}
      <p>{film.note}</p>
      {film.id === "rush" && (
        <a className="jr-inspect" href="/joyride?inspect=rush">
          <ScanLine size={18} aria-hidden /> Inspect the Mustang crash in 3D
        </a>
      )}
    </section>
  );
}

export function JoyrideFilms({ watch }: { watch: string }) {
  const selected = films.find((film) => film.id === watch) ?? films[0];
  return (
    <main className="jr-films">
      <div className="jr-theater">
        <header>
          {selected.id === "rush" ? (
            <a href="/joyride"><ArrowLeft size={17} aria-hidden /> All events</a>
          ) : (
            <a href="/"><ArrowLeft size={17} aria-hidden /> Pine Gap</a>
          )}
          {selected.id === "rush" ? (
            <a href="/joyride?challenge=rush">Race the film <ArrowUpRight size={18} aria-hidden /></a>
          ) : (
            <a href="/joyride">Play Joyride <ArrowUpRight size={18} aria-hidden /></a>
          )}
        </header>
        <h1>Joyride <span>Films</span></h1>
        <div className="jr-program">
          <Screening film={selected} key={selected.id} />
          <nav aria-label="Joyride films">
            {films.map((film) => (
              <a
                key={film.id}
                href={`/joyride?watch=${film.id}`}
                aria-current={film === selected ? "page" : undefined}
              >
                <img src={film.poster} width="160" height="90" alt="" />
                <span>
                  {film.title}
                  <small>{film === selected ? "Selected · " : ""}{film.duration}</small>
                </span>
              </a>
            ))}
          </nav>
        </div>
      </div>
    </main>
  );
}
