export const TRAVEL_KMH = 20;

export interface Point {
  lat: number;
  lng: number;
}

export function distanceKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Whole minutes, rounded up once, so the filtered, shown and stored values always agree. */
export const travelMinutes = (from: Point, to: Point) => Math.ceil((distanceKm(from, to) / TRAVEL_KMH) * 60);

/** A cart is cooked in parallel: the slowest dish decides. */
export const etaMinutes = (prepMinutes: number[], travel: number) => Math.max(0, ...prepMinutes) + travel;
