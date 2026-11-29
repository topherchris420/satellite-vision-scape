import { describe, expect, test } from "bun:test";
import { buildings, canMove, collectEvidence, evidence, freshCampaign, parseCampaign, recordFirstImpression, submitVerdict, HQ, CAR } from "../src/game/campaign/sanFierro";

describe("browser San Fierro campaign", () => {
  test("verdict requires all evidence, and collection is idempotent", () => {
    let state = freshCampaign();
    expect(submitVerdict(state, "accept").verdict).toBeNull();
    state = collectEvidence(state, "witness");
    expect(collectEvidence(state, "witness")).toBe(state);
    for (const e of evidence) state = collectEvidence(state, e.id);
    const completed = submitVerdict(state, "abstain");
    expect(completed.verdict).toBe("abstain");
    expect(submitVerdict(completed, "accept")).toBe(completed);
    expect(parseCampaign(JSON.stringify(completed))).toEqual(completed);
  });
  test("malformed and impossible saves cannot skip collection", () => {
    for (const value of [null, "{", "[]", '{"version":2}', '{"version":1,"collected":null}']) expect(parseCampaign(value)).toEqual(freshCampaign());
    expect(parseCampaign('{"version":1,"collected":["witness","witness","fake"],"verdict":"accept"}')).toEqual({ version: 1, collected: ["witness"], verdict: null });
  });
  test("first impression is optional, captures only one observation, and is never a verdict", () => {
    const fresh = freshCampaign();
    expect(recordFirstImpression(fresh, "accept")).toBe(fresh);
    for (const item of evidence) {
      const one = collectEvidence(fresh, item.id);
      const noted = recordFirstImpression(one, "accept");
      expect(noted.firstImpression).toEqual({ evidence: item.id, verdict: "accept" });
      expect(noted.verdict).toBeNull();
      expect(recordFirstImpression(noted, "reject")).toBe(noted);
      expect(submitVerdict(noted, "accept")).toBe(noted);
      const remaining = evidence.filter((e) => e.id !== item.id);
      const complete = remaining.reduce((state, e) => collectEvidence(state, e.id), noted);
      const skipped = remaining.reduce((state, e) => collectEvidence(state, e.id), one);
      expect(recordFirstImpression(skipped, "reject")).toBe(skipped);
      for (const final of ["accept", "reject", "abstain"] as const) {
        const filed = submitVerdict(complete, final);
        expect(filed.verdict).toBe(submitVerdict(skipped, final).verdict);
        expect(parseCampaign(JSON.stringify(filed))).toEqual({
          ...filed, collected: evidence.map((e) => e.id),
        });
      }
    }
    expect(freshCampaign().firstImpression).toBeUndefined();
  });

  test("drops impressions with invalid decisions or undiscovered evidence", () => {
    for (const firstImpression of [
      { evidence: "witness", verdict: "score" },
      { evidence: "sensor", verdict: "reject" },
      { evidence: "fake", verdict: "accept" },
    ]) {
      expect(parseCampaign(JSON.stringify({
        ...collectEvidence(freshCampaign(), "witness"), firstImpression,
      })).firstImpression).toBeUndefined();
    }
  });

  test("every interaction is on a walkable street, buildings and boundary block motion", () => {
    for (const p of [...evidence, HQ, CAR]) {
      expect(canMove(p.x, p.z)).toBe(true);
      expect(canMove(p.x, p.z, 1.5)).toBe(true);
    }
    for (const b of buildings) expect(canMove(b.x, b.z)).toBe(false);
    expect(canMove(47, 0)).toBe(false);
  });
});
