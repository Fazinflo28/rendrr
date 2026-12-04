import { describe, expect, it } from "vitest";
import { cloudPriority, cloudSpeed, cloudThreads } from "../src/billing";

describe("Rendrr's cloud speed by plan", () => {
  it("Free and Editor 1x, Agency 2x, Studio 4x; anything else 1x", () => {
    expect(["trial", "starter", "agency", "studio", "comp", "nope", null].map(cloudSpeed)).toEqual([1, 1, 2, 4, 4, 1, 1]);
  });
  it("the faster plan goes first in the line", () => {
    expect([cloudPriority("studio"), cloudPriority("agency"), cloudPriority("starter")]).toEqual([1, 2, 3]);
  });
  it("threads: 4 a 1x, never more than the server has", () => {
    expect([cloudThreads("starter", 16), cloudThreads("agency", 16), cloudThreads("studio", 16), cloudThreads("studio", 6)]).toEqual([4, 8, 16, 6]);
  });
});
