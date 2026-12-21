import { describe, expect, it } from "vitest";
import {
  PREDICTION_BUCKETS,
  bucketForRuns,
  bucketIndex,
  pointsForPrediction,
} from "@krikbuzz/shared";

describe("bucketForRuns", () => {
  it("maps run totals to buckets", () => {
    expect(bucketForRuns(0)).toBe("0-5");
    expect(bucketForRuns(5)).toBe("0-5");
    expect(bucketForRuns(6)).toBe("6-10");
    expect(bucketForRuns(10)).toBe("6-10");
    expect(bucketForRuns(11)).toBe("11+");
    expect(bucketForRuns(30)).toBe("11+");
  });
});

describe("pointsForPrediction", () => {
  it("scores exact=10, adjacent=3, non-adjacent=0", () => {
    expect(pointsForPrediction("6-10", "6-10")).toBe(10);
    expect(pointsForPrediction("6-10", "0-5")).toBe(3);
    expect(pointsForPrediction("6-10", "11+")).toBe(3);
    expect(pointsForPrediction("0-5", "11+")).toBe(0);
    expect(pointsForPrediction("11+", "0-5")).toBe(0);
  });
});

describe("bucketIndex", () => {
  it("orders buckets adjacently", () => {
    expect(bucketIndex("0-5")).toBe(0);
    expect(bucketIndex("6-10")).toBe(1);
    expect(bucketIndex("11+")).toBe(2);
    expect(PREDICTION_BUCKETS).toHaveLength(3);
  });
});
