export const DIMS = {
  channel: {
    values: ["meta_ads", "google_search", "tiktok", "email", "affiliate", "youtube"],
    probs: [0.3, 0.24, 0.16, 0.14, 0.09, 0.07],
  },
  region: {
    values: ["us_east", "us_west", "uk", "eu_central", "apac"],
    probs: [0.31, 0.27, 0.15, 0.16, 0.11],
  },
  device: {
    values: ["ios", "android", "desktop_mac", "desktop_win"],
    probs: [0.36, 0.34, 0.11, 0.19],
  },
  landing_variant: {
    values: ["hero_video", "social_proof", "price_anchor", "minimal"],
    probs: [0.28, 0.26, 0.22, 0.24],
  },
  customer_tier: {
    values: ["new", "returning", "vip", "reactivated"],
    probs: [0.52, 0.3, 0.07, 0.11],
  },
  promo_code: {
    values: ["none", "WELCOME10", "SAVE15", "FREESHIP"],
    probs: [0.58, 0.19, 0.12, 0.11],
  },
} as const;

export type Dimension = keyof typeof DIMS;

export const DIMENSIONS = Object.keys(DIMS) as Dimension[];

export const SESSION_COUNT = 12_000;
export const BASE_CONVERSION = 0.042;
export const ORDER_VALUE_MEAN = 68;
export const ORDER_VALUE_SIGMA = 0.6;
export const BUDGET_USD = 12_000;

export function isDimension(value: string): value is Dimension {
  return value in DIMS;
}
