const STATUS = {
  invalid_input: 400,
  unauthorized: 401,
  invalid_credentials: 401,
  signup_failed: 400,
  rate_limited: 429,
  forbidden: 403,
  dish_not_found: 404,
  restaurant_not_found: 404,
  order_not_found: 404,
  confirmation_not_found: 404,
  unsafe_dish: 422,
  allergy_in_chat: 422,
  allergy_unclear: 409,
  wrong_city: 422,
  quantity_limit: 422,
  restaurant_closed: 409,
  cart_has_other_restaurant: 409,
  empty_cart: 409,
  confirmation_used: 409,
  confirmation_expired: 409,
  cart_changed: 409,
  price_changed: 409,
  address_changed: 409,
  already_cancelled: 409,
  cannot_cancel: 409,
} as const;

export type ErrorCode = keyof typeof STATUS;

/**
 * An expected failure. `code` is stable; `hint` tells the caller, often an agent, what to do next
 * and is required so no error can leave it out.
 */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly hint: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}
