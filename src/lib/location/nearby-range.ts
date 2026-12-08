export const NEARBY_RADII = [100, 250, 500, 1000, 10000] as const;
export type NearbyRadius = (typeof NEARBY_RADII)[number];
export type NearbyDistanceBand = 'within 100 m' | 'within 500 m' | 'within 1 km' | 'within 10 km';

export const DEFAULT_NEARBY_RADIUS: NearbyRadius = 500;

export function parseNearbyRadius(value: unknown): NearbyRadius | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  return NEARBY_RADII.find((radius) => radius === Number(value)) ?? null;
}

export function formatNearbyRadius(radius: NearbyRadius): string {
  return radius >= 1000 ? `${radius / 1000} km` : `${radius} m`;
}
