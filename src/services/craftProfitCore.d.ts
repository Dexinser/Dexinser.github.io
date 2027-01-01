export interface CraftBasePrices {
  ironIngot: number;
  hemp: number;
  log: number;
}

export interface CraftRecipe {
  id: string;
  name: string;
  ironIngot: number;
  hemp: number;
  log: number;
  formulaText: string;
  defaultPrice: number | null;
  waresKeys: string[];
  note: string;
}

export interface CraftArbitrageRow extends CraftRecipe {
  rawCost: number;
  breakEvenPrice: number;
  productPrice: number | null;
  netGain: number | null;
  roiPct: number | null;
  perIronIngot: number | null;
  perHemp: number | null;
}

export interface CraftArbitrageOptions {
  basePrices?: Partial<CraftBasePrices>;
  productPrices?: Record<string, number | null | undefined>;
  freeWildHemp?: boolean;
}

export interface CraftArbitrageResult {
  basePrices: CraftBasePrices;
  effectiveHempPrice: number;
  freeWildHemp: boolean;
  rows: CraftArbitrageRow[];
  bestNetGainId: string | null;
  bestPerIronId: string | null;
}

export const DEFAULT_BASE_PRICES: Readonly<CraftBasePrices>;
export const CRAFT_RECIPES: CraftRecipe[];

export function evaluateCraftArbitrage(options?: CraftArbitrageOptions): CraftArbitrageResult;
