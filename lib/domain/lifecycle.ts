export const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type Stage = (typeof STAGES)[number];
export type OrderStatus = Stage | "CANCELLED";

export type StageSeconds = Record<Exclude<Stage, "DELIVERED">, number>;

const DEFAULTS: StageSeconds = { PLACED: 30, ACCEPTED: 30, PREPARING: 60, OUT_FOR_DELIVERY: 60 };

/** Read on each call so a demo or a test can change it without a restart. */
export function stageSeconds(env: Record<string, string | undefined> = process.env): StageSeconds {
  const read = (stage: keyof StageSeconds) => {
    const value = Number(env[`ORDER_${stage}_SECONDS`] || DEFAULTS[stage]);
    return Number.isFinite(value) && value >= 0 ? value : DEFAULTS[stage];
  };
  return {
    PLACED: read("PLACED"), ACCEPTED: read("ACCEPTED"),
    PREPARING: read("PREPARING"), OUT_FOR_DELIVERY: read("OUT_FOR_DELIVERY"),
  };
}

/** Status is a function of time since the order was placed; nothing runs in the background. */
export function statusAt(elapsedSeconds: number, stages: StageSeconds): { status: Stage; nextInSeconds: number | null } {
  let end = 0;
  for (const status of ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] as const) {
    end += stages[status];
    if (elapsedSeconds < end) return { status, nextInSeconds: Math.ceil(end - elapsedSeconds) };
  }
  return { status: "DELIVERED", nextInSeconds: null };
}

/** Orders can be cancelled while PLACED or ACCEPTED, which is this long after placing. */
export const cancelWindowSeconds = (s: StageSeconds) => s.PLACED + s.ACCEPTED;
