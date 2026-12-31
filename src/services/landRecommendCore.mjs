/**
 * Live land recommendations: filter claimed lots, then pick unique lots by playstyle.
 * Distances are straight-line metres on the official X/Z plane.
 */

export function dist2(x1, z1, x2, z2) {
  return Math.hypot(x1 - x2, z1 - z2);
}

function roundM(n) {
  return Math.round(n);
}

function nearestOf(lot, places) {
  let best = null;
  for (const place of places) {
    if (!place || typeof place.x !== "number" || typeof place.z !== "number") continue;
    const dist = dist2(lot.x, lot.z, place.x, place.z);
    if (!best || dist < best.dist) {
      best = { ...place, dist };
    }
  }
  return best;
}

function takeBest(candidates, scoreFn) {
  if (!candidates.length) return null;
  let best = candidates[0];
  let bestScore = scoreFn(best);
  for (let i = 1; i < candidates.length; i++) {
    const item = candidates[i];
    const score = scoreFn(item);
    const cheaper =
      score === bestScore && (item.price ?? Number.POSITIVE_INFINITY) < (best.price ?? Number.POSITIVE_INFINITY);
    if (score < bestScore || cheaper) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

function marketOf(getMarket, lot) {
  const market = typeof getMarket === "function" ? getMarket(lot) : null;
  return {
    claimed: Boolean(market?.claimed),
    price: typeof market?.price === "number" && Number.isFinite(market.price) ? market.price : null
  };
}

/**
 * @param {{
 *   lotsByIsland: Record<string, Array<{ id: string, x: number, z: number, y: number, area?: number }>>,
 *   getMarket?: (lot: { id: string, x: number, z: number }) => { claimed?: boolean, price?: number | null },
 *   places: {
 *     city: { x: number, z: number },
 *     aldanoreHarbour: { x: number, z: number },
 *     store: { x: number, z: number },
 *     edda: { x: number, z: number },
 *     saw: { x: number, z: number },
 *     furnace: { x: number, z: number },
 *     airfield: { x: number, z: number },
 *     catacomb: { x: number, z: number },
 *     aldanoreMines: Array<{ id: string, short: string, x: number, z: number }>,
 *     anarnoreHarbour: { x: number, z: number },
 *     cafe: { x: number, z: number },
 *     town: { x: number, z: number },
 *     roast: { x: number, z: number },
 *     anarnoreAir: { x: number, z: number },
 *     helkanoreHarbour: { x: number, z: number },
 *     helkanoreMines: Array<{ id: string, short: string, x: number, z: number }>,
 *     narondoHarbour: { x: number, z: number },
 *     narondoMines: Array<{ id: string, short: string, x: number, z: number }>
 *   },
 *   islandAvailable?: Record<string, number>,
 *   islandTotal?: Record<string, number>
 * }} input
 */
export function buildLandRecommendations(input) {
  const lotsByIsland = input.lotsByIsland || {};
  const places = input.places;
  const picked = new Set();
  const cards = [];

  const unclaimed = (slug) => {
    const out = [];
    for (const lot of lotsByIsland[slug] || []) {
      if (picked.has(lot.id)) continue;
      const market = marketOf(input.getMarket, lot);
      if (market.claimed) continue;
      out.push({ lot, price: market.price });
    }
    return out;
  };

  const pick = (slug, scoreFn, filterFn) => {
    const candidates = unclaimed(slug).filter((item) => (filterFn ? filterFn(item) : true));
    const chosen = takeBest(candidates, scoreFn);
    if (!chosen) return null;
    picked.add(chosen.lot.id);
    return chosen;
  };

  const dailyAldanore = [
    { id: "city", name: "主城", x: places.city.x, z: places.city.z },
    { id: "harbour", name: "港口", x: places.aldanoreHarbour.x, z: places.aldanoreHarbour.z },
    { id: "store", name: "货栈仓库", x: places.store.x, z: places.store.z },
    { id: "edda", name: "艾达商行", x: places.edda.x, z: places.edda.z },
    { id: "saw", name: "锯木厂", x: places.saw.x, z: places.saw.z },
    { id: "furnace", name: "熔炉/工作台", x: places.furnace.x, z: places.furnace.z }
  ];

  const hub = pick("aldanore", ({ lot, price }) => {
    const dStore = dist2(lot.x, lot.z, places.store.x, places.store.z);
    const dEdda = dist2(lot.x, lot.z, places.edda.x, places.edda.z);
    const dCity = dist2(lot.x, lot.z, places.city.x, places.city.z);
    const dWork = Math.min(
      dist2(lot.x, lot.z, places.saw.x, places.saw.z),
      dist2(lot.x, lot.z, places.furnace.x, places.furnace.z)
    );
    const dHarb = dist2(lot.x, lot.z, places.aldanoreHarbour.x, places.aldanoreHarbour.z);
    return dStore * 1.0 + dEdda * 0.7 + dCity * 0.8 + dWork * 0.6 + dHarb * 0.25 + (price ?? 22000) / 50;
  }, ({ price }) => price === null || price <= 22000);

  if (hub) {
    const dStore = roundM(dist2(hub.lot.x, hub.lot.z, places.store.x, places.store.z));
    const dEdda = roundM(dist2(hub.lot.x, hub.lot.z, places.edda.x, places.edda.z));
    const dCity = roundM(dist2(hub.lot.x, hub.lot.z, places.city.x, places.city.z));
    const dSaw = roundM(dist2(hub.lot.x, hub.lot.z, places.saw.x, places.saw.z));
    cards.push({
      tier: "主岛日常枢纽",
      tierCls: "badge-ready",
      lot: hub.lot,
      islandSlug: "aldanore",
      price: hub.price,
      title: "仓库 / 艾达 / 锯木厂综合最近未售",
      why: `距货栈 ${dStore}m、艾达 ${dEdda}m、主城 ${dCity}m、锯木厂 ${dSaw}m。主城贴脸地大多已售，这块是当前仍可买、日常跑商和加工最省路的位置。`,
      distances: [
        { label: "货栈", meters: dStore },
        { label: "艾达", meters: dEdda },
        { label: "主城", meters: dCity },
        { label: "锯木厂", meters: dSaw }
      ]
    });
  }

  const hasBudgetPrices = unclaimed("aldanore").some((item) => item.price !== null);
  const budget = pick(
    "aldanore",
    ({ lot, price }) => dist2(lot.x, lot.z, places.city.x, places.city.z) + (price ?? 10000) / 80,
    hasBudgetPrices ? ({ price }) => price !== null && price <= 10000 : undefined
  );
  if (budget) {
    const nearest = nearestOf(budget.lot, dailyAldanore);
    const dCity = roundM(dist2(budget.lot.x, budget.lot.z, places.city.x, places.city.z));
    const dStore = roundM(dist2(budget.lot.x, budget.lot.z, places.store.x, places.store.z));
    const nearName = nearest?.name ?? "主城";
    const nearDist = roundM(nearest?.dist ?? dCity);
    cards.push({
      tier: "1 金以内 · 主岛低预算",
      tierCls: "badge-ready",
      lot: budget.lot,
      islandSlug: "aldanore",
      price: budget.price,
      title: "1 金内距主城最近的未售地",
      why: `主城周边 1 金内地块已售罄。这块距主城约 ${dCity}m、货栈 ${dStore}m，是当前 1 金预算里离主城最近的落脚点；想更近仓库或加工点需要提高预算。`,
      distances: [
        { label: "主城", meters: dCity },
        { label: "货栈", meters: dStore },
        ...(nearName !== "主城" && nearName !== "货栈仓库" ? [{ label: nearName, meters: nearDist }] : [])
      ]
    });
  }

  const miner = pick("aldanore", ({ lot, price }) => {
    const nearest = nearestOf(lot, places.aldanoreMines);
    return (nearest?.dist ?? 99999) + (price ?? 18000) / 120;
  });
  if (miner) {
    const nearest = nearestOf(miner.lot, places.aldanoreMines);
    const dCity = roundM(dist2(miner.lot.x, miner.lot.z, places.city.x, places.city.z));
    const mineName = nearest ? `${nearest.short} 洞口` : "矿洞";
    const mineDist = roundM(nearest?.dist ?? 0);
    cards.push({
      tier: "矿工优选 · 距矿洞最近未售",
      tierCls: "badge-accent",
      lot: miner.lot,
      islandSlug: "aldanore",
      price: miner.price,
      title: `${nearest?.short ?? "矿洞"} 附近可用地块`,
      why: `距 ${mineName} 约 ${mineDist}m、距主城 ${dCity}m。T4 门口近地已售，这里按剩余地块的矿洞距离和售价综合挑选。`,
      distances: [
        { label: mineName, meters: mineDist },
        { label: "主城", meters: dCity }
      ]
    });
  }

  const catacomb = pick("aldanore", ({ lot }) => dist2(lot.x, lot.z, places.catacomb.x, places.catacomb.z));
  if (catacomb) {
    const dPf = roundM(dist2(catacomb.lot.x, catacomb.lot.z, places.catacomb.x, places.catacomb.z));
    const dCity = roundM(dist2(catacomb.lot.x, catacomb.lot.z, places.city.x, places.city.z));
    cards.push({
      tier: "刷本优选 · 距苍火墓窟最近未售",
      tierCls: "badge-catacomb",
      lot: catacomb.lot,
      islandSlug: "aldanore",
      price: catacomb.price,
      title: "苍火墓窟前哨集结点",
      why: `距苍火墓窟入口约 ${dPf}m、距主城 ${dCity}m。适合组队集结和开荒补给，墓窟门口近地已售时会自动换成下一块最近未售。`,
      distances: [
        { label: "苍火墓窟", meters: dPf },
        { label: "主城", meters: dCity }
      ]
    });
  }

  const air = pick("aldanore", ({ lot }) => dist2(lot.x, lot.z, places.airfield.x, places.airfield.z));
  if (air) {
    const dAir = roundM(dist2(air.lot.x, air.lot.z, places.airfield.x, places.airfield.z));
    const dCity = roundM(dist2(air.lot.x, air.lot.z, places.city.x, places.city.z));
    const portal = dAir <= 350;
    cards.push({
      tier: portal ? "招牌曝光 · 距飞艇场最近未售" : "飞艇场方向 · 当前最近未售",
      tierCls: "badge-accent",
      lot: air.lot,
      islandSlug: "aldanore",
      price: air.price,
      title: portal ? "飞艇场人流门户" : "飞艇场近旁已售，改推最近剩余地",
      why: portal
        ? `距鲸背草坪飞艇坪仅 ${dAir}m，适合立招牌或摆摊。`
        : `飞艇场门口地块已售。当前最近未售距飞艇坪约 ${dAir}m、距主城 ${dCity}m，曝光不如门口地，但仍是飞艇方向最近可买位置。`,
      distances: [
        { label: "飞艇坪", meters: dAir },
        { label: "主城", meters: dCity }
      ]
    });
  }

  const anarPlaces = [
    { id: "harbour", name: "太阳岛港口", x: places.anarnoreHarbour.x, z: places.anarnoreHarbour.z },
    { id: "cafe", name: "劳夫咖啡馆", x: places.cafe.x, z: places.cafe.z },
    { id: "town", name: "Mareta 镇", x: places.town.x, z: places.town.z },
    { id: "roast", name: "烘焙馆", x: places.roast.x, z: places.roast.z },
    { id: "air", name: "配重场飞艇坪", x: places.anarnoreAir.x, z: places.anarnoreAir.z }
  ];
  const anar = pick("anarnore", ({ lot, price }) => {
    const nearest = nearestOf(lot, anarPlaces);
    return (nearest?.dist ?? 99999) + (price ?? 10000) / 50;
  });
  if (anar) {
    const dHarb = roundM(dist2(anar.lot.x, anar.lot.z, places.anarnoreHarbour.x, places.anarnoreHarbour.z));
    const dTown = roundM(dist2(anar.lot.x, anar.lot.z, places.town.x, places.town.z));
    const dCafe = roundM(dist2(anar.lot.x, anar.lot.z, places.cafe.x, places.cafe.z));
    const dRoast = roundM(dist2(anar.lot.x, anar.lot.z, places.roast.x, places.roast.z));
    cards.push({
      tier: "太阳岛入门 · 当前最近未售",
      tierCls: "badge-unknown",
      lot: anar.lot,
      islandSlug: "anarnore",
      price: anar.price,
      title: "港口 / 镇子 / 烘焙馆综合最近",
      why: `距港口 ${dHarb}m、镇子 ${dTown}m、咖啡馆 ${dCafe}m、烘焙馆 ${dRoast}m。镇旁近地已售，这块是当前仍可买、去种咖啡和补给相对最近的副基地；交易税 6%。`,
      distances: [
        { label: "港口", meters: dHarb },
        { label: "镇子", meters: dTown },
        { label: "咖啡馆", meters: dCafe },
        { label: "烘焙馆", meters: dRoast }
      ]
    });
  }

  const helka = pick("helkanore", ({ lot }) => {
    const nearest = nearestOf(lot, places.helkanoreMines);
    return nearest?.dist ?? 99999;
  });
  if (helka) {
    const nearest = nearestOf(helka.lot, places.helkanoreMines);
    const dMine = roundM(nearest?.dist ?? 0);
    const dHarb = roundM(dist2(helka.lot.x, helka.lot.z, places.helkanoreHarbour.x, places.helkanoreHarbour.z));
    const remain = input.islandAvailable?.helkanore;
    cards.push({
      tier: "高预算 · 冰岛稀缺未售",
      tierCls: "badge-danger",
      lot: helka.lot,
      islandSlug: "helkanore",
      price: helka.price,
      title: "冰之地贴近矿洞的剩余地标",
      why: `冰之地目前剩余 ${remain ?? "若干"} 块，此块距 ${nearest?.short ?? "矿洞"} 约 ${dMine}m、港口 ${dHarb}m。适合高预算建立外岛采矿前哨。`,
      distances: [
        { label: nearest ? `${nearest.short} 洞口` : "矿洞", meters: dMine },
        { label: "港口", meters: dHarb }
      ]
    });
  } else {
    const total = input.islandTotal?.helkanore ?? (lotsByIsland.helkanore || []).length ?? 5;
    cards.push({
      tier: "冰之地 · 已售罄",
      tierCls: "badge-depleted",
      lot: null,
      islandSlug: "helkanore",
      price: null,
      title: `冰之地 ${total}/${total} 已全部售罄`,
      why: "冰之地全部地块均已被认领。可转看火之石岛或主岛剩余矿洞地块。",
      soldOutText: "已售罄",
      distances: []
    });
  }

  const narondo = pick("narondo", ({ lot, price }) => {
    const dHarb = dist2(lot.x, lot.z, places.narondoHarbour.x, places.narondoHarbour.z);
    const nearestMine = nearestOf(lot, places.narondoMines);
    return dHarb * 0.55 + (nearestMine?.dist ?? 99999) * 0.45 + (price ?? 26000) / 80;
  });
  if (narondo) {
    const dHarb = roundM(dist2(narondo.lot.x, narondo.lot.z, places.narondoHarbour.x, places.narondoHarbour.z));
    const nearestMine = nearestOf(narondo.lot, places.narondoMines);
    const dMine = roundM(nearestMine?.dist ?? 0);
    cards.push({
      tier: "火之石 · 低税率矿业中转",
      tierCls: "badge-imminent",
      lot: narondo.lot,
      islandSlug: "narondo",
      price: narondo.price,
      title: "港口与矿洞兼顾的未售地",
      why: `距港口 ${dHarb}m、距 ${nearestMine?.short ?? "矿洞"} ${dMine}m。交易税仅 3%，适合跑火岛矿、又要方便靠岸补给的玩家。`,
      distances: [
        { label: "港口", meters: dHarb },
        { label: nearestMine ? `${nearestMine.short} 洞口` : "矿洞", meters: dMine }
      ]
    });
  }

  const peak = pick("aldanore", ({ lot }) => -lot.y);
  if (peak) {
    const dCity = roundM(dist2(peak.lot.x, peak.lot.z, places.city.x, places.city.z));
    cards.push({
      tier: "海景地标 · 主岛最高海拔未售",
      tierCls: "badge-imminent",
      lot: peak.lot,
      islandSlug: "aldanore",
      price: peak.price,
      title: `海拔 ${peak.lot.y}m 俯瞰海景位`,
      why: `当前主岛仍可认领的最高海拔地块，距主城约 ${dCity}m。视野开阔，适合观景台与夜间招牌；日常跑商不如枢纽地方便。`,
      distances: [
        { label: "海拔", meters: peak.lot.y },
        { label: "主城", meters: dCity }
      ]
    });
  }

  const tolLeft = unclaimed("tol-lome");
  if (tolLeft.length > 0) {
    const chosen = takeBest(tolLeft, ({ lot }) => -lot.y);
    if (chosen) {
      picked.add(chosen.lot.id);
      cards.push({
        tier: "高预算 · 暮岛绝版未售",
        tierCls: "badge-danger",
        lot: chosen.lot,
        islandSlug: "tol-lome",
        price: chosen.price,
        title: "暮之岛绝版稀缺藏品",
        why: "全服仅 2 块绝版小岛地块，实用补给弱，主要是身份象征与稀缺收藏。",
        distances: []
      });
    }
  } else {
    const total = input.islandTotal?.["tol-lome"] ?? (lotsByIsland["tol-lome"] || []).length ?? 2;
    cards.push({
      tier: "暮之岛 · 已售罄",
      tierCls: "badge-depleted",
      lot: null,
      islandSlug: "tol-lome",
      price: null,
      title: `暮之岛 ${total}/${total} 已全部售罄`,
      why: "全服仅有的 2 块暮之岛地块均已被认领，暂无法购入。",
      soldOutText: "已售罄",
      distances: []
    });
  }

  return cards;
}
