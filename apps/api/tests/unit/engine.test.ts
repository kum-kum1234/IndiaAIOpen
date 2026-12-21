import { describe, expect, it } from "vitest";
import {
  generateDelivery,
  mulberry32,
  overNumberForBall,
  oversDisplay,
  runRate,
} from "../../src/simulator/engine";

describe("oversDisplay", () => {
  it("formats legal balls as overs.balls", () => {
    expect(oversDisplay(0).label).toBe("0.0");
    expect(oversDisplay(1).label).toBe("0.1");
    expect(oversDisplay(6).label).toBe("1.0");
    expect(oversDisplay(62).label).toBe("10.2"); // not 10.33
  });
});

describe("runRate", () => {
  it("is runs / legal overs", () => {
    expect(runRate(30, 60)).toBe(3);
    expect(runRate(10, 12)).toBe(5);
  });
  it("returns null when no legal balls", () => {
    expect(runRate(5, 0)).toBeNull();
  });
});

describe("overNumberForBall", () => {
  it("detects over boundaries on legal balls", () => {
    expect(overNumberForBall(0)).toMatchObject({ overNumber: 1, ballInOver: 1, isNewOver: true });
    expect(overNumberForBall(5)).toMatchObject({ overNumber: 1, ballInOver: 6 });
    expect(overNumberForBall(6)).toMatchObject({ overNumber: 2, ballInOver: 1, isNewOver: true });
    expect(overNumberForBall(17)).toMatchObject({ overNumber: 3, ballInOver: 6 });
  });
});

describe("mulberry32", () => {
  it("is deterministic for a seed", () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    for (let i = 0; i < 10; i++) expect(a()).toBe(b());
  });
});

describe("generateDelivery", () => {
  it("produces cricket-consistent outcomes over many samples", () => {
    const rng = mulberry32(7);
    let legal = 0;
    let illegal = 0;
    for (let i = 0; i < 5000; i++) {
      const d = generateDelivery(rng);
      expect(d.runsOffBat).toBeGreaterThanOrEqual(0);
      expect(d.extras).toBeGreaterThanOrEqual(0);
      expect(d.totalRuns ?? d.runsOffBat + d.extras).toBeGreaterThanOrEqual(0);
      if (d.extraType === "wide" || d.extraType === "no_ball") {
        expect(d.isLegal).toBe(false);
        expect(d.extras).toBeGreaterThanOrEqual(1);
        illegal++;
      } else {
        expect(d.isLegal).toBe(true);
        legal++;
      }
      if (d.isWicket) {
        expect(d.wicketType).toBeTruthy();
      }
      if (d.extraType === "bye" || d.extraType === "leg_bye") {
        expect(d.runsOffBat).toBe(0);
        expect(d.extras).toBeGreaterThan(0);
      }
    }
    expect(legal).toBeGreaterThan(illegal);
  });
});
