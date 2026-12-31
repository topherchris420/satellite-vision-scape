import type { How, JoyrideState } from "./model";
import { CHAIN_WINDOW } from "./takedown";

/**
 * Things to try. Three are on offer at a time and each asks for something you set
 * out to do, so pile-ups, which happen to you, count for none of them.
 * They read a finished run. The run never knows.
 */
export const BOOK_KEY = "pine-gap.joyride.contracts.v1";
export const PAY = [200, 400, 800] as const;
const OFFERED = 3;
const LEVELS = PAY.length;

interface Contract {
  id: string;
  name: string;
  goal: (need: number) => string;
  /** The target at each level. */
  needs: readonly [number, number, number];
  /** What a run did towards it, or null when it was not that kind of run. */
  have: (run: JoyrideState) => number | null;
  unit?: string;
  /** Less is better, and this much more than the target is no progress at all. */
  over?: number;
}

const meant = (run: JoyrideState) => run.takedown?.log.filter((e) => e.how !== "pileup") ?? [];
const fell = (how: How) => (run: JoyrideState) => meant(run).filter((e) => e.how === how).length;
const some = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;
/** Judged only in a run that got away, and in the event it is about. */
const escaped =
  (event: (run: JoyrideState) => boolean, have: (run: JoyrideState) => number) =>
  (run: JoyrideState) => (run.status === "escaped" && event(run) ? have(run) : null);

function longestChain(run: JoyrideState) {
  let best = 0,
    links = 0,
    last = -Infinity;
  for (const { t } of meant(run)) {
    links = t - last < CHAIN_WINDOW ? links + 1 : 1;
    best = Math.max(best, links);
    last = t;
  }
  return best;
}

/** In the order they are first offered. The targets come from what scripted drivers reach. */
const CONTRACTS = [
  {
    id: "rail",
    name: "Barrier work",
    goal: (n) => `Put ${some(n, "cruiser")} into the rail in one run`,
    needs: [2, 4, 6],
    have: fell("rail"),
  },
  {
    id: "near",
    name: "Paint swap",
    goal: (n) => `Get ${n} near misses in one run`,
    needs: [4, 8, 12],
    have: (r) => r.takedown?.nearMisses ?? 0,
  },
  {
    id: "jumps",
    name: "Airborne",
    goal: (n) => `Jump ${some(n, "roadblock")} in one run`,
    needs: [1, 2, 3],
    have: (r) => r.jumps,
  },
  {
    id: "spin",
    name: "Tail out",
    goal: (n) => `Spin ${some(n, "cruiser")} out by the rear corner`,
    needs: [1, 2, 3],
    have: fell("spin"),
  },
  {
    id: "clean",
    name: "Clean escape",
    goal: (n) =>
      n
        ? `Escape a fight with ${n} crash${n === 1 ? "" : "es"} at most`
        : "Escape a fight uncrashed",
    needs: [2, 1, 0],
    have: escaped(
      (r) => !!r.takedown,
      (r) => r.takedown!.crashes,
    ),
    unit: " crashes",
    over: 3,
  },
  {
    id: "rush",
    name: "Time in hand",
    goal: (n) => `Finish Dome Rush with ${n} seconds left`,
    needs: [5, 9, 12],
    have: escaped(
      (r) => !!r.takedown?.rush,
      (r) => Math.max(0, r.limit - r.elapsed),
    ),
    unit: " s",
  },
  {
    id: "counter",
    name: "Return to sender",
    goal: (n) => `Counter ${some(n, "ram")} in one run`,
    needs: [1, 2, 3],
    have: fell("counter"),
  },
  {
    id: "oncoming",
    name: "Wrong way",
    goal: (n) => `Drive ${n.toLocaleString("en")} m into oncoming traffic`,
    needs: [400, 800, 1200],
    have: (r) => Math.floor(r.takedown?.oncoming ?? 0),
    unit: " m",
  },
  {
    id: "duel",
    name: "Clear air",
    goal: (n) => (n > 1 ? `Beat the gold coupé by ${n} m` : "Beat the gold coupé"),
    needs: [1, 50, 150],
    have: escaped(
      (r) => !!r.takedown?.duel,
      (r) => Math.max(1, Math.floor(r.car.s - r.police[0].s)),
    ),
    unit: " m",
  },
  {
    id: "revenge",
    name: "Not done yet",
    goal: (n) => `Take ${some(n, "cruiser")} down with your own wreck`,
    needs: [1, 2, 3],
    have: fell("revenge"),
  },
  {
    id: "drift",
    name: "Long slide",
    goal: (n) => `Slide for ${n} m without a break`,
    needs: [25, 40, 60],
    have: (r) => Math.floor(r.longestDrift),
    unit: " m",
  },
  {
    id: "kinds",
    name: "Full repertoire",
    goal: (n) => `Take cruisers down ${n} different ways in one run`,
    needs: [3, 4, 5],
    have: (r) => new Set(meant(r).map((e) => e.how)).size,
  },
  {
    id: "chain",
    name: "Keep it going",
    goal: (n) => `Chain ${n} takedowns, ${CHAIN_WINDOW} seconds apart at most`,
    needs: [3, 5, 8],
    have: longestChain,
  },
  {
    id: "missile",
    name: "Friendly fire",
    goal: (n) => `Lead Air One's missiles onto ${some(n, "cruiser")}`,
    needs: [1, 2, 3],
    have: fell("missile"),
  },
  {
    id: "fast",
    name: "No detours",
    goal: (n) => `Escape Takedown within ${n} seconds`,
    needs: [64, 58, 54],
    have: escaped(
      (r) => !!r.takedown && !r.takedown.rush && !r.takedown.duel,
      (r) => r.elapsed,
    ),
    unit: " s",
    over: 20,
  },
  {
    id: "pursuit",
    name: "Old school",
    goal: (n) => `Escape Pursuit after dodging or breaking ${n} police moves`,
    needs: [2, 4, 6],
    have: escaped(
      (r) => !r.takedown,
      (r) => r.dodges + r.breaks,
    ),
  },
] as const satisfies readonly Contract[];

export type ContractId = (typeof CONTRACTS)[number]["id"];
const IDS = CONTRACTS.map((c) => c.id);
const contract = (id: ContractId): Contract => CONTRACTS.find((c) => c.id === id)!;

/** What this browser remembers. Those on offer are the first three waiting. */
export interface Book {
  /** Runs driven to their end. */
  runs: number;
  queue: ContractId[];
  /** How many times each has been done. At three it is finished. */
  level: Record<ContractId, number>;
}
export const newBook = (): Book => ({
  runs: 0,
  queue: [...IDS],
  level: Object.fromEntries(IDS.map((id) => [id, 0])) as Book["level"],
});

export interface Offer {
  id: ContractId;
  name: string;
  goal: string;
  need: number;
  unit: string;
  pay: number;
}

export function onOffer(book: Book): Offer[] {
  return book.queue.slice(0, OFFERED).map((id) => {
    const { name, goal, needs, unit = "" } = contract(id);
    const need = needs[book.level[id]];
    return { id, name, goal: goal(need), need, unit, pay: PAY[book.level[id]] };
  });
}

/** What a run did towards an offer. A share of 1 is done. */
export function progress({ id, need }: Offer, run: JoyrideState) {
  const { have: read, over } = contract(id);
  const have = read(run);
  if (have === null) return { have, share: 0 };
  const share = over ? 1 - (have - need) / over : have / need;
  return { have, share: Math.max(0, Math.min(1, share)) };
}

/** The same in words, or nothing when it was not that kind of run. */
export function tally(offer: Offer, run: JoyrideState): string {
  const { have } = progress(offer, run);
  if (have === null) return "";
  const { over } = contract(offer.id);
  const read = offer.unit === " s" ? have.toFixed(1) : have.toLocaleString("en");
  const unit = have === 1 ? offer.unit.replace(/es$/, "") : offer.unit;
  return over ? read + unit : `${read} of ${offer.need.toLocaleString("en")}${offer.unit}`;
}

/** Pays what a finished run has done, and puts new ones on offer for the next. */
export function settle(book: Book, run: JoyrideState): { book: Book; done: Offer[]; paid: number } {
  if (run.status === "running") return { book, done: [], paid: 0 };
  const done = onOffer(book).filter((offer) => progress(offer, run).share >= 1);
  const level = { ...book.level };
  for (const { id } of done) level[id]++;
  const again = done.map((o) => o.id).filter((id) => level[id] < LEVELS);
  const queue = book.queue.filter((id) => !done.some((o) => o.id === id)).concat(again);
  return {
    book: { runs: book.runs + 1, queue, level },
    done,
    paid: done.reduce((sum, o) => sum + o.pay, 0),
  };
}

/** Puts one that does not suit you at the back, and the next one in its place. */
export function swap(book: Book, id: ContractId): Book {
  const at = book.queue.indexOf(id);
  if (at < 0 || at >= OFFERED || book.queue.length <= OFFERED) return book;
  const queue = [...book.queue];
  queue[at] = queue[OFFERED];
  queue.splice(OFFERED, 1);
  return { ...book, queue: [...queue, id] };
}

/** The offer this run came nearest to finishing, of those it did not. */
export function closest(offers: Offer[], run: JoyrideState): Offer | null {
  let best: Offer | null = null,
    most = -1;
  for (const offer of offers) {
    const { share } = progress(offer, run);
    if (share < 1 && share > most) [best, most] = [offer, share];
  }
  return best;
}

/** Storage is the player's to edit. Keep what makes sense and offer the rest again. */
export function parseBook(raw: string | null): Book {
  const book = newBook();
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<Book> | null;
    if (!saved || typeof saved !== "object") return book;
    const whole = (v: unknown, most: number) =>
      Number.isInteger(v) ? Math.max(0, Math.min(v as number, most)) : 0;
    book.runs = whole(saved.runs, 999_999);
    for (const id of IDS) book.level[id] = whole(saved.level?.[id], LEVELS);
    const waiting = Array.isArray(saved.queue) ? saved.queue.filter((id) => IDS.includes(id)) : [];
    book.queue = [...new Set([...waiting, ...IDS])].filter((id) => book.level[id] < LEVELS);
    return book;
  } catch {
    return newBook();
  }
}
