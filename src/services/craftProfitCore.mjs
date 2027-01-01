/**
 * WORLD 0.132.11+ Ada daily wares craft arbitrage calculator.
 * Pure JS module shared by frontend UI and node:test unit tests.
 */

export const DEFAULT_BASE_PRICES = Object.freeze({
  ironIngot: 5,
  hemp: 6,
  log: 1
});

export const CRAFT_RECIPES = [
  {
    id: "lantern",
    name: "提灯",
    ironIngot: 3,
    hemp: 1,
    log: 0,
    formulaText: "3 铁锭 + 1 麻",
    defaultPrice: null,
    waresKeys: ["lantern"],
    note: "永不磨损"
  },
  {
    id: "iron_plate",
    name: "铁板",
    ironIngot: 4,
    hemp: 0,
    log: 0,
    formulaText: "4 铁锭",
    defaultPrice: null,
    waresKeys: ["iron_plate", "ironPlate"],
    note: "18s，占 2×2"
  },
  {
    id: "iron_chain",
    name: "铁链",
    ironIngot: 4,
    hemp: 0,
    log: 0,
    formulaText: "4 铁锭",
    defaultPrice: null,
    waresKeys: ["iron_chain", "ironChain", "chain"],
    note: "纯铁件，不耗麻"
  },
  {
    id: "iron_sign",
    name: "铁牌",
    ironIngot: 4,
    hemp: 0,
    log: 0,
    formulaText: "4 铁锭",
    defaultPrice: null,
    waresKeys: ["iron_sign", "ironSign"],
    note: "纯铁件，不耗麻"
  },
  {
    id: "tent",
    name: "Thole 帐篷",
    ironIngot: 5,
    hemp: 18,
    log: 2,
    formulaText: "5 铁锭 + 18 麻 + 2 原木",
    defaultPrice: null,
    waresKeys: ["tent", "thole_tent"],
    note: "由 8 帆布 + 4 木料 + 2 铁锭 + 1 提灯 + 1 麻绳折算"
  },
  {
    id: "canvas",
    name: "帆布",
    ironIngot: 0,
    hemp: 2,
    log: 0,
    formulaText: "2 麻",
    defaultPrice: null,
    waresKeys: ["canvas"],
    note: "工作台免费制作"
  },
  {
    id: "rope",
    name: "麻绳",
    ironIngot: 0,
    hemp: 1,
    log: 0,
    formulaText: "1 麻",
    defaultPrice: 7,
    waresKeys: ["rope", "hemp_rope"],
    note: "制绳坊制作，默认参考价 7 铜"
  },
  {
    id: "sail",
    name: "船帆",
    ironIngot: 0,
    hemp: 2,
    log: 0,
    formulaText: "2 麻",
    defaultPrice: 14,
    waresKeys: ["sail"],
    note: "制帆坊制作，默认参考价 14 铜"
  },
  {
    id: "beam",
    name: "大梁",
    ironIngot: 0,
    hemp: 0,
    log: 2,
    formulaText: "2 原木",
    defaultPrice: null,
    waresKeys: ["beam"],
    note: "工作台制作"
  },
  {
    id: "wood_sign",
    name: "木牌",
    ironIngot: 0,
    hemp: 0,
    log: 2,
    formulaText: "2 原木",
    defaultPrice: null,
    waresKeys: ["wood_sign", "woodSign"],
    note: "工作台制作"
  },
  {
    id: "campfire",
    name: "篝火包",
    ironIngot: 0,
    hemp: 0,
    log: 2,
    formulaText: "2 原木",
    defaultPrice: 3,
    waresKeys: ["campfire", "campfire_kit"],
    note: "默认参考价 3 铜"
  },
  {
    id: "charcoal_batch",
    name: "1 原木烧 2 木炭",
    ironIngot: 0,
    hemp: 0,
    log: 1,
    formulaText: "1 原木（→2 木板→2 木炭）",
    defaultPrice: 4,
    waresKeys: [],
    note: "基准 2 铜/块 × 2 = 4 铜"
  },
  {
    id: "axe",
    name: "伐木斧",
    ironIngot: 2,
    hemp: 0,
    log: 0.5,
    formulaText: "2 铁锭 + 1 木料(0.5 原木)",
    defaultPrice: null,
    waresKeys: ["axe", "felling_axe"],
    note: "15s"
  },
  {
    id: "pickaxe",
    name: "鹤嘴镐",
    ironIngot: 3,
    hemp: 0,
    log: 0.5,
    formulaText: "3 铁锭 + 1 木料(0.5 原木)",
    defaultPrice: null,
    waresKeys: ["pickaxe", "pick"],
    note: "28s，占 2×3"
  },
  {
    id: "rubber",
    name: "生胶（Ehtelë 割胶）",
    ironIngot: 0,
    hemp: 0,
    log: 0,
    formulaText: "零耗材（清泉岛割胶）",
    defaultPrice: null,
    waresKeys: ["rubber", "raw_rubber"],
    note: "割胶工具永不磨损，约 1 分钟/块"
  }
];

function round2(val) {
  return Math.round(val * 100) / 100;
}

function toFiniteNonNegative(val, fallback) {
  if (val === null || val === undefined || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Evaluate craft arbitrage against raw material selling prices.
 * @param {{
 *   basePrices?: { ironIngot?: number, hemp?: number, log?: number },
 *   productPrices?: Record<string, number | null | undefined>,
 *   freeWildHemp?: boolean
 * }} [options]
 */
export function evaluateCraftArbitrage(options = {}) {
  const rawBase = options.basePrices || {};
  const basePrices = {
    ironIngot: toFiniteNonNegative(rawBase.ironIngot, DEFAULT_BASE_PRICES.ironIngot),
    hemp: toFiniteNonNegative(rawBase.hemp, DEFAULT_BASE_PRICES.hemp),
    log: toFiniteNonNegative(rawBase.log, DEFAULT_BASE_PRICES.log)
  };
  const freeWildHemp = Boolean(options.freeWildHemp);
  const effectiveHempPrice = freeWildHemp ? 0 : basePrices.hemp;
  const productPrices = options.productPrices || {};

  const rows = CRAFT_RECIPES.map((recipe) => {
    const ironCost = recipe.ironIngot * basePrices.ironIngot;
    const hempCost = recipe.hemp * effectiveHempPrice;
    const logCost = recipe.log * basePrices.log;
    const rawCost = round2(ironCost + hempCost + logCost);
    const breakEvenPrice = rawCost;

    const rawPrice = productPrices[recipe.id];
    const hasPrice =
      rawPrice !== null &&
      rawPrice !== undefined &&
      rawPrice !== "" &&
      Number.isFinite(Number(rawPrice)) &&
      Number(rawPrice) >= 0;
    const productPrice = hasPrice ? round2(Number(rawPrice)) : null;

    let netGain = null;
    let roiPct = null;
    let perIronIngot = null;
    let perHemp = null;

    if (productPrice !== null) {
      netGain = round2(productPrice - rawCost);
      roiPct = rawCost > 0 ? round2(((productPrice - rawCost) / rawCost) * 100) : null;

      const nonIronCost = hempCost + logCost;
      perIronIngot = recipe.ironIngot > 0 ? round2((productPrice - nonIronCost) / recipe.ironIngot) : null;

      const nonHempCost = ironCost + logCost;
      perHemp = recipe.hemp > 0 ? round2((productPrice - nonHempCost) / recipe.hemp) : null;
    }

    return {
      ...recipe,
      rawCost,
      breakEvenPrice,
      productPrice,
      netGain,
      roiPct,
      perIronIngot,
      perHemp
    };
  });

  // Sort: priced items first by netGain descending; unpriced items after by rawCost ascending.
  rows.sort((a, b) => {
    const aHas = a.productPrice !== null;
    const bHas = b.productPrice !== null;
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    if (aHas && bHas) {
      if (b.netGain !== a.netGain) return b.netGain - a.netGain;
      return a.rawCost - b.rawCost;
    }
    return a.rawCost - b.rawCost;
  });

  let bestNetGainId = null;
  let bestNetGainVal = 0;
  let bestPerIronId = null;
  let bestPerIronVal = basePrices.ironIngot;

  for (const r of rows) {
    if (r.productPrice === null) continue;
    if (r.netGain !== null && r.netGain > bestNetGainVal) {
      bestNetGainVal = r.netGain;
      bestNetGainId = r.id;
    }
    if (r.ironIngot > 0 && r.perIronIngot !== null && r.perIronIngot > bestPerIronVal) {
      bestPerIronVal = r.perIronIngot;
      bestPerIronId = r.id;
    }
  }

  return {
    basePrices,
    effectiveHempPrice,
    freeWildHemp,
    rows,
    bestNetGainId,
    bestPerIronId
  };
}
