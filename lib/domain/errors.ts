export type ErrorCode = "invalid_input" | "unauthorized" | "invalid_credentials" | "signup_failed" | "rate_limited" | "forbidden";

const STATUS: Record<ErrorCode, number> = {
  invalid_input: 400, unauthorized: 401, invalid_credentials: 401, signup_failed: 400, rate_limited: 429, forbidden: 403,
};

/** An expected failure. `hint` tells the caller, often an agent, what to do next. */
export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly hint?: string) {
    super(message);
    this.status = STATUS[code];
  }
}
