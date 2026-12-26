import { describe, expect, it } from "vitest";
import { etaMinutes, travelMinutes } from "../../lib/domain/eta";
import { cancelWindowSeconds, stageSeconds, statusAt } from "../../lib/domain/lifecycle";

describe("eta", () => {
  it("rounds travel up and adds the slowest dish", () => {
    const pune = { lat: 18.5204, lng: 73.8567 };
    expect(travelMinutes(pune, pune)).toBe(0);
    // 0.01 degrees of latitude is about 1.11 km: 3.34 minutes at 20 km/h.
    expect(travelMinutes(pune, { ...pune, lat: pune.lat + 0.01 })).toBe(4);
    expect(etaMinutes([10, 25, 18], 4)).toBe(29);
  });
});

describe("lifecycle", () => {
  const stages = stageSeconds({});

  it.each([
    [0, "PLACED"], [29.9, "PLACED"], [30, "ACCEPTED"], [59.9, "ACCEPTED"], [60, "PREPARING"],
    [119.9, "PREPARING"], [120, "OUT_FOR_DELIVERY"], [179.9, "OUT_FOR_DELIVERY"], [180, "DELIVERED"],
  ])("is at %ss: %s", (elapsed, status) => expect(statusAt(elapsed, stages).status).toBe(status));

  it("can be configured, and ignores nonsense", () => {
    const s = stageSeconds({ ORDER_PLACED_SECONDS: "5", ORDER_ACCEPTED_SECONDS: "-1", ORDER_PREPARING_SECONDS: "x" });
    expect(s).toEqual({ PLACED: 5, ACCEPTED: 30, PREPARING: 60, OUT_FOR_DELIVERY: 60 });
    expect(cancelWindowSeconds(s)).toBe(35);
  });
});
