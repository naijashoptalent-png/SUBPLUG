import { PricingTier } from '../config/constants';
import { percentOf } from '../utils/money';

/** The prices a given account pays, resolved once per request. */
export interface PricingContext {
  tier: PricingTier;
  dataDiscountPercent: number;
  cableDiscountPercent: number;
  waiveFees: boolean;
}

export const STANDARD_PRICING: PricingContext = {
  tier: 'STANDARD',
  dataDiscountPercent: 0,
  cableDiscountPercent: 0,
  waiveFees: false,
};

/** Never below provider cost, so an agent sale can never lose money. */
export function agentPrice(sellingMinor: number, costMinor: number, percent: number): number {
  if (percent <= 0) return sellingMinor;
  const discounted = sellingMinor - percentOf(sellingMinor, percent);
  return Math.min(sellingMinor, Math.max(discounted, costMinor, 1));
}
