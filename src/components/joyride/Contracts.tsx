import { RefreshCw } from "lucide-react";
import { onOffer, progress, tally, type Book, type ContractId } from "@/game/joyride/contracts";
import type { JoyrideState } from "@/game/joyride/model";

/** The three on offer. With a run, how far it got towards each. */
export function Contracts({
  book,
  run,
  swap,
}: {
  book: Book;
  run?: JoyrideState | null;
  swap?: (id: ContractId) => void;
}) {
  const offers = onOffer(book);
  if (!offers.length)
    return <p className="joy-contracts">Every contract is done. The road is yours.</p>;
  return (
    <section className="joy-contracts" aria-label="Contracts">
      <h2>Contracts</h2>
      <ul>
        {offers.map((offer) => (
          <li key={offer.id}>
            <div>
              <b>{offer.name}</b> <em>${offer.pay}</em>
              <small>
                {offer.goal}
                {run && tally(offer, run) && <span> · {tally(offer, run)}</span>}
              </small>
              {run && (
                <i aria-hidden="true">
                  <i style={{ width: progress(offer, run).share * 100 + "%" }} />
                </i>
              )}
            </div>
            {swap && book.queue.length > offers.length && (
              <button
                aria-label={"Swap " + offer.name}
                title="Swap for another contract"
                onClick={() => swap(offer.id)}
              >
                <RefreshCw size={15} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
