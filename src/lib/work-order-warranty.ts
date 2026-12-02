export const WARRANTY_MONTH_OPTIONS = [3, 6, 12] as const;
export type WarrantyMonths = (typeof WARRANTY_MONTH_OPTIONS)[number];

export function isWarrantyMonths(value: unknown): value is WarrantyMonths {
  return value === 3 || value === 6 || value === 12;
}
