import type { ExtraType } from "@krikbuzz/shared";

/** Deterministic seeded RNG (mulberry32) for reproducible tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DeliveryOutcome {
  runsOffBat: number;
  extraType: ExtraType;
  /** Extra runs credited to the team but not to batters (wides, no-balls, byes...). */
  extras: number;
  isWicket: boolean;
  wicketType: string | null;
  isLegal: boolean;
}

const WICKET_TYPES = ["bowled", "caught", "lbw", "run_out", "stumped"];

function pickWicketType(rng: () => number): string {
  return WICKET_TYPES[Math.floor(rng() * WICKET_TYPES.length)];
}

/**
 * Generate a single delivery outcome using weighted random choices.
 * The result is cricket-consistent: illegal deliveries (wide / no-ball)
 * carry their extra run and do not count as legal balls.
 */
export function generateDelivery(rng: () => number): DeliveryOutcome {
  const r = rng();

  // Illegal deliveries
  if (r < 0.04) {
    // Wide: extras = 1 (the wide itself). Rarely a couple of byes off the wide.
    const byes = rng() < 0.05 ? 1 + Math.floor(rng() * 2) : 0;
    return {
      runsOffBat: 0,
      extraType: "wide",
      extras: 1 + byes,
      isWicket: false, // simplified: no run-outs on wides in the simulator
      wicketType: null,
      isLegal: false,
    };
  }
  if (r < 0.08) {
    // No-ball: 1 no-ball extra + whatever the batter does off the bat.
    const bat = batOutcome(rng);
    return {
      runsOffBat: bat.runs,
      extraType: "no_ball",
      extras: 1,
      isWicket: bat.wicket,
      wicketType: bat.wicket ? pickWicketType(rng) : null,
      isLegal: false,
    };
  }

  // Bye / leg-bye: legal delivery, all runs are extras.
  if (r < 0.10) {
    const runs = 1 + Math.floor(rng() * 3); // 1-3
    return {
      runsOffBat: 0,
      extraType: rng() < 0.5 ? "bye" : "leg_bye",
      extras: runs,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }

  // Occasional penalty runs (rare).
  if (r < 0.105) {
    return {
      runsOffBat: 0,
      extraType: "penalty",
      extras: 5,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }

  // Legal delivery off the bat.
  const bat = batOutcome(rng);
  // Boundary check: 4/6 are legal bat shots.
  return {
    runsOffBat: bat.runs,
    extraType: "none",
    extras: 0,
    isWicket: bat.wicket,
    wicketType: bat.wicket ? pickWicketType(rng) : null,
    isLegal: true,
  };
}

function batOutcome(rng: () => number): { runs: number; wicket: boolean } {
  const r = rng();
  if (r < 0.085) return { runs: 0, wicket: true };
  if (r < 0.16) return { runs: 0, wicket: false }; // dot
  if (r < 0.28) return { runs: 1, wicket: false };
  if (r < 0.34) return { runs: 2, wicket: false };
  if (r < 0.355) return { runs: 3, wicket: false };
  if (r < 0.43) return { runs: 4, wicket: false };
  if (r < 0.48) return { runs: 6, wicket: false };
  return { runs: 0, wicket: false };
}

export function oversDisplay(legalBalls: number): { overs: number; balls: number; label: string } {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return { overs, balls, label: `${overs}.${balls}` };
}

export function runRate(totalRuns: number, legalBalls: number): number | null {
  if (legalBalls <= 0) return null;
  return Math.round((totalRuns / (legalBalls / 6)) * 100) / 100;
}

export function overNumberForBall(legalBallsInInnings: number): {
  overNumber: number; // 1-based
  ballInOver: number; // 1-based legal ball index within over
  isNewOver: boolean;
} {
  const completedOvers = Math.floor(legalBallsInInnings / 6);
  const ballInOver = (legalBallsInInnings % 6) + 1;
  return {
    overNumber: completedOvers + 1,
    ballInOver,
    isNewOver: legalBallsInInnings % 6 === 0,
  };
}
