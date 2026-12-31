import lotsSnapshotRaw from "../data/lotsSnapshot.json";
import { renderLotMap } from "../components/lotMap";
import { ISLAND_CN } from "../components/tunnelChart";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import type { AtlasModule, LotEntry, LotsSnapshot } from "../types/world";
import { copyToClipboard, el, fmtClock, fmtRelativeAgo } from "../utils/dom";

const lotsSnapshot = lotsSnapshotRaw as LotsSnapshot;

interface IslandMeta {
  slug: string;
  tax: string;
  avgPrice: string;
  minPrice: string;
  facilities: string;
  verdict: string;
  tone: string;
}

const ISLAND_LAND_META: IslandMeta[] = [
  { slug: "aldanore", tax: "9%", avgPrice: "约 1 金 19 银", minPrice: "约 56 银", facilities: "艾达商行 · Pelendur 仓库 · 4 大工作台 · 造船厂 · 苍火墓窟 · 响堂剧院 · 飞艇场 · 5 洞", verdict: "综合第一首选", tone: "badge-ready" },
  { slug: "anarnore", tax: "6%", avgPrice: "约 78.6 银", minPrice: "约 50 银", facilities: "Mareta 镇 · 劳夫咖啡馆 · 飞艇场（配重场）· 2 洞 20 脉", verdict: "性价比入门", tone: "badge-accent" },
  { slug: "narondo", tax: "3%", avgPrice: "约 2 金 61 银", minPrice: "—", facilities: "4 洞 32 脉（无固定艾达 / 仓库 NPC）", verdict: "矿业中转站", tone: "badge-imminent" },
  { slug: "ehtele", tax: "3%", avgPrice: "约 3 金 93 银", minPrice: "—", facilities: "泉水小岛 · 无矿道（仅 8 块地）", verdict: "稀缺海景收藏", tone: "badge-unknown" },
  { slug: "laiquahresta", tax: "3%", avgPrice: "约 3 金 89 银", minPrice: "—", facilities: "绿之岸 · 无矿道（仅 6 块地）", verdict: "稀缺度假收藏", tone: "badge-unknown" },
  { slug: "helkanore", tax: "3%", avgPrice: "约 4 金 85 银", minPrice: "最高 5 金", facilities: "冰岩火山 · 4 洞 37 脉全图最肥（无艾达/仓库）", verdict: "顶级矿业地标", tone: "badge-danger" },
  { slug: "tol-lome", tax: "3%", avgPrice: "约 4 金 95 银", minPrice: "最高 5 金", facilities: "暮之岛 · 无矿道（全图仅 2 块绝版地）", verdict: "全服绝版藏品", tone: "badge-danger" }
];

function dist2(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x1 - x2, z1 - z2);
}

function formatCopperPrice(copper: number | null): string {
  if (copper === null || !Number.isFinite(copper)) return "待同步";
  const c = Math.round(copper);
  const gold = Math.floor(c / 10000);
  const silver = Math.floor((c % 10000) / 100);
  const rem = c % 100;
  const parts: string[] = [];
  if (gold > 0) parts.push(`${gold} 金`);
  if (silver > 0 || (gold > 0 && rem > 0)) parts.push(`${gold > 0 ? String(silver).padStart(2, "0") : silver} 银`);
  if (rem > 0 || parts.length === 0) parts.push(`${rem} 铜`);
  return parts.join(" ");
}

interface DynamicRecCard {
  tier: string;
  tierCls: string;
  lot: LotEntry | null;
  islandSlug: string;
  price: number | null;
  title: string;
  why: string;
  soldOutText?: string;
}

export const landAdvisorModule: AtlasModule = {
  id: "land-advisor",
  title: "买地选址",
  description: "七岛 682 块真实地块数据对比、实时已认领过滤、认领上限统计与按预算最优推荐",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    let islandFilter = "aldanore";
    let claimFilter: "available" | "all" | "claimed" = "available";
    let sortBy: "hub" | "price-asc" | "price-desc" | "catacomb" | "mine" | "airfield" | "elevation" = "hub";
    let query = "";
    let selectedLotView: { islandSlug: string; lot: LotEntry; title?: string } | null = null;

    const alda = worldData.byIslandSlug.get("aldanore");
    const cityX = worldData.snapshot.city?.area.x ?? 75.6;
    const cityZ = worldData.snapshot.city?.area.z ?? 1009;
    const harbX = alda?.harbour.x ?? -106.7;
    const harbZ = alda?.harbour.z ?? 1235.7;
    const t4 = worldData.byTunnelId.get("aldanore-t4");
    const t4X = t4?.mouth.x ?? 372;
    const t4Z = t4?.mouth.z ?? 864;
    const pfX = -415;
    const pfZ = 626;
    const airX = 820;
    const airZ = 1180;
    const helkaT4 = worldData.byTunnelId.get("helkanore-t4");
    const helkaT2 = worldData.byTunnelId.get("helkanore-t2");
    const anar = worldData.byIslandSlug.get("anarnore");

    // Static top answer banner
    const syncBanner = el("div", { className: "banner ok" });
    root.appendChild(syncBanner);

    // Ownership limit & live multiplicity FAQ card
    const limitCard = el("div", { className: "card", style: "display:grid;gap:8px;" });
    root.appendChild(limitCard);

    // 7-Island comparison table
    const islTableWrap = el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": "七岛地块与设施对比" });
    const islTbody = el("tbody");
    const islCaption = el("caption");
    islTableWrap.appendChild(
      el("table", null,
        islCaption,
        el("thead", null,
          el("tr", null,
            el("th", { textContent: "岛屿" }),
            el("th", { textContent: "地块 / 实时剩余" }),
            el("th", { textContent: "最低未售 / 均价" }),
            el("th", { textContent: "交易税" }),
            el("th", { textContent: "核心设施与 NPC" }),
            el("th", { textContent: "选址定位" })
          )
        ),
        islTbody
      )
    );
    root.appendChild(islTableWrap);

    // Dynamic Unclaimed Recommended Lots
    const recHeading = el("h2", { className: "card-title", style: "padding-inline:2px;", textContent: "动态推荐（仅挑选实时未认领地块）" });
    const recGrid = el("div", { className: "cards-grid" });
    root.appendChild(el("div", { style: "display:grid;gap:8px;" }, recHeading, recGrid));

    const lotMapCard = el("div", { className: "card lot-map-card", hidden: true });
    root.appendChild(lotMapCard);

    function islandLots(slug: string): LotEntry[] {
      return lotsSnapshot.islands[slug] ?? [];
    }

    function closeLotMap(): void {
      selectedLotView = null;
      lotMapCard.hidden = true;
      lotMapCard.replaceChildren();
      renderAll();
    }

    function openLotMap(islandSlug: string, lot: LotEntry, title?: string): void {
      selectedLotView = { islandSlug, lot, title };
      renderAll();
      lotMapCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    // Interactive 682-Lot Explorer
    const islandSel = el("select", { className: "input", "aria-label": "筛选岛屿" },
      el("option", { value: "all", textContent: `全部七岛 (${lotsSnapshot.totalLots})` }),
      ...worldData.islands.map((isl) =>
        el("option", { value: isl.slug, textContent: `${ISLAND_CN[isl.slug] ?? isl.name} (${lotsSnapshot.islands[isl.slug]?.length ?? 0})` })
      )
    );
    islandSel.value = islandFilter;

    const claimSel = el("select", { className: "input", "aria-label": "认领状态筛选" },
      el("option", { value: "available", textContent: "仅看未认领（可买）" }),
      el("option", { value: "all", textContent: `全部 ${lotsSnapshot.totalLots} 块` }),
      el("option", { value: "claimed", textContent: "仅看已认领" })
    );
    claimSel.value = claimFilter;

    const sortSel = el("select", { className: "input", "aria-label": "排序偏好" },
      el("option", { value: "hub", textContent: "距本岛港口/主城最近" }),
      el("option", { value: "price-asc", textContent: "实时价格从低到高" }),
      el("option", { value: "price-desc", textContent: "实时价格从高到低" }),
      el("option", { value: "mine", textContent: "距最近矿洞口最近" }),
      el("option", { value: "catacomb", textContent: "距苍火墓窟最近" }),
      el("option", { value: "airfield", textContent: "距飞艇场最近" }),
      el("option", { value: "elevation", textContent: "海拔最高（海景视野）" })
    );
    sortSel.value = sortBy;

    const searchInput = el("input", {
      type: "search",
      className: "input",
      placeholder: "搜地块编号，如 l470",
      "aria-label": "搜索地块编号"
    });

    const lotTbody = el("tbody");
    const lotCountSpan = el("span", { className: "small muted mono" });

    function nearestMineDist(slug: string, x: number, z: number): number | null {
      const tunnels = (worldData.tunnelsByIsland.get(slug) ?? []).filter((t) => t.kind !== "catacomb");
      if (tunnels.length === 0) return null;
      return Math.min(...tunnels.map((t) => dist2(x, z, t.mouth.x, t.mouth.z)));
    }

    function buildRecommendations(): DynamicRecCard[] {
      const lm = stateStore.getLotMarket();
      const picked = new Set<string>();
      const cards: DynamicRecCard[] = [];

      const unclaimed = (slug: string): LotEntry[] =>
        (lotsSnapshot.islands[slug] ?? []).filter((l) => !stateStore.isLotClaimed(l) && !picked.has(l.id));

      const takeBest = (slug: string, score: (l: LotEntry, price: number | null) => number, filter?: (l: LotEntry, price: number | null) => boolean): { lot: LotEntry; price: number | null } | null => {
        const candidates = unclaimed(slug)
          .map((lot) => ({ lot, price: stateStore.getLotPrice(lot) }))
          .filter((x) => (filter ? filter(x.lot, x.price) : true));
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => score(a.lot, a.price) - score(b.lot, b.price));
        const chosen = candidates[0];
        picked.add(chosen.lot.id);
        return chosen;
      };

      // 1. <= 1 gold best value on Aldanore
      const hasAldaPrices = unclaimed("aldanore").some((l) => stateStore.getLotPrice(l) !== null);
      const cheapAlda = takeBest(
        "aldanore",
        (l) => dist2(l.x, l.z, cityX, cityZ) + dist2(l.x, l.z, harbX, harbZ) * 0.5,
        hasAldaPrices ? (_l, p) => p !== null && p <= 10000 : undefined
      );
      if (cheapAlda) {
        const dCity = Math.round(dist2(cheapAlda.lot.x, cheapAlda.lot.z, cityX, cityZ));
        const dHarb = Math.round(dist2(cheapAlda.lot.x, cheapAlda.lot.z, harbX, harbZ));
        cards.push({
          tier: "1 金以内 · 主岛高性价比",
          tierCls: "badge-ready",
          lot: cheapAlda.lot,
          islandSlug: "aldanore",
          price: cheapAlda.price,
          title: "1 金预算内距主城最近未售地块",
          why: `距主城中心约 ${dCity}m、港口约 ${dHarb}m。${hasAldaPrices ? "实时价格 ≤ 1 金，" : "当前价格待同步，"}适合手头刚凑够 1 金想先上车主岛的玩家。`
        });
      }

      // 2. 1~2 gold comprehensive hub on Aldanore
      const hubAlda = takeBest(
        "aldanore",
        (l) =>
          dist2(l.x, l.z, cityX, cityZ) +
          dist2(l.x, l.z, harbX, harbZ) * 0.6 +
          dist2(l.x, l.z, t4X, t4Z) * 0.7 +
          dist2(l.x, l.z, pfX, pfZ) * 0.6,
        hasAldaPrices ? (_l, p) => p === null || p <= 20000 : undefined
      );
      if (hubAlda) {
        const dCity = Math.round(dist2(hubAlda.lot.x, hubAlda.lot.z, cityX, cityZ));
        const dHarb = Math.round(dist2(hubAlda.lot.x, hubAlda.lot.z, harbX, harbZ));
        const dT4 = Math.round(dist2(hubAlda.lot.x, hubAlda.lot.z, t4X, t4Z));
        const dPf = Math.round(dist2(hubAlda.lot.x, hubAlda.lot.z, pfX, pfZ));
        cards.push({
          tier: "1~2 金 · 主岛综合地王",
          tierCls: "badge-ready",
          lot: hubAlda.lot,
          islandSlug: "aldanore",
          price: hubAlda.price,
          title: "主城/港口/T4/墓窟四向均衡未售",
          why: `距主城 ${dCity}m · 港口 ${dHarb}m · T4 ${dT4}m · 苍火墓窟 ${dPf}m。兼顾卖货、存仓、挖矿、刷本与挂招牌。`
        });
      }

      // 3. Closest unclaimed to T4
      const t4Pick = takeBest("aldanore", (l) => dist2(l.x, l.z, t4X, t4Z));
      if (t4Pick) {
        const dT4 = Math.round(dist2(t4Pick.lot.x, t4Pick.lot.z, t4X, t4Z));
        const dCity = Math.round(dist2(t4Pick.lot.x, t4Pick.lot.z, cityX, cityZ));
        cards.push({
          tier: "矿工优选 · 距 T4 最近未售",
          tierCls: "badge-accent",
          lot: t4Pick.lot,
          islandSlug: "aldanore",
          price: t4Pick.price,
          title: "T4 门户最近可用地块",
          why: `距 T4 洞口仅 ${dT4}m、距主城 ${dCity}m。矿洞刷矿与 T4 深处木门探索往返最短。`
        });
      }

      // 4. Closest unclaimed to Catacomb
      const pfPick = takeBest("aldanore", (l) => dist2(l.x, l.z, pfX, pfZ));
      if (pfPick) {
        const dPf = Math.round(dist2(pfPick.lot.x, pfPick.lot.z, pfX, pfZ));
        cards.push({
          tier: "刷本优选 · 距苍火墓窟最近未售",
          tierCls: "badge-catacomb",
          lot: pfPick.lot,
          islandSlug: "aldanore",
          price: pfPick.price,
          title: "苍火墓窟前哨集结点",
          why: `距苍火墓窟入口仅 ${dPf}m！适合搭 Thole 7 人语音帐篷组队集结、挂井架招牌，开荒补给最近。`
        });
      }

      // 5. Closest unclaimed to Airfield
      const airPick = takeBest("aldanore", (l) => dist2(l.x, l.z, airX, airZ));
      if (airPick) {
        const dAir = Math.round(dist2(airPick.lot.x, airPick.lot.z, airX, airZ));
        cards.push({
          tier: "招牌曝光 · 距飞艇场最近未售",
          tierCls: "badge-accent",
          lot: airPick.lot,
          islandSlug: "aldanore",
          price: airPick.price,
          title: "飞艇场人流门户",
          why: `距主岛 ↔ 太阳岛飞艇场（鲸背草坪）仅 ${dAir}m。天然流量口，最适合立苏灯/铁索屏广告招牌或摆摊。`
        });
      }

      // 6. Helkanore scarce unclaimed (or explicit sold-out card)
      const helkaPick = takeBest("helkanore", (l) =>
        Math.min(
          dist2(l.x, l.z, helkaT4?.mouth.x ?? -4260, helkaT4?.mouth.z ?? -1340),
          dist2(l.x, l.z, helkaT2?.mouth.x ?? -4580, helkaT2?.mouth.z ?? -1340)
        )
      );
      if (helkaPick) {
        const dT4 = Math.round(dist2(helkaPick.lot.x, helkaPick.lot.z, helkaT4?.mouth.x ?? -4260, helkaT4?.mouth.z ?? -1340));
        cards.push({
          tier: "高预算 · 冰岛稀缺未售",
          tierCls: "badge-danger",
          lot: helkaPick.lot,
          islandSlug: "helkanore",
          price: helkaPick.price,
          title: "冰之地贴近 T4/T2 矿业地标",
          why: `全岛仅 5 块地，此块距冰岛 T4 约 ${dT4}m。适合高预算建立外岛采矿前哨与长期收藏。`
        });
      } else {
        const hTotal = lm?.byIsland.helkanore?.total ?? lotsSnapshot.islands.helkanore?.length ?? 5;
        cards.push({
          tier: "冰之地 · 已售罄",
          tierCls: "badge-depleted",
          lot: null,
          islandSlug: "helkanore",
          price: null,
          title: `冰之地 ${hTotal}/${hTotal} 已全部售罄`,
          why: "冰之地全部地块均已被其他玩家认领，暂不再推荐已售编号。可转看火之石岛（narondo）或主岛优质地块。",
          soldOutText: "已售罄"
        });
      }

      // 7. Tol Lome rare unclaimed (or explicit sold-out card)
      const tolPick = takeBest("tol-lome", (l) => l.y);
      if (tolPick) {
        cards.push({
          tier: "高预算 · 暮岛绝版未售",
          tierCls: "badge-danger",
          lot: tolPick.lot,
          islandSlug: "tol-lome",
          price: tolPick.price,
          title: "暮之岛绝版稀缺藏品",
          why: "全服仅 2 块绝版小岛地块，实用补给弱，纯粹身份象征与稀缺收藏。"
        });
      } else {
        const tTotal = lm?.byIsland["tol-lome"]?.total ?? lotsSnapshot.islands["tol-lome"]?.length ?? 2;
        cards.push({
          tier: "暮之岛 · 已售罄",
          tierCls: "badge-depleted",
          lot: null,
          islandSlug: "tol-lome",
          price: null,
          title: `暮之岛 ${tTotal}/${tTotal} 已全部售罄`,
          why: "全服仅有的 2 块暮之岛地块均已被认领，暂无法购入。",
          soldOutText: "已售罄"
        });
      }

      // 8. Highest elevation unclaimed on Aldanore
      const peakPick = takeBest("aldanore", (l) => -l.y);
      if (peakPick) {
        cards.push({
          tier: "海景地标 · 主岛最高海拔未售",
          tierCls: "badge-imminent",
          lot: peakPick.lot,
          islandSlug: "aldanore",
          price: peakPick.price,
          title: `海拔 ${peakPick.lot.y}m 俯瞰海景位`,
          why: "当前主岛仍可认领的最高海拔地块，视野开阔，适合建观景台与夜间发光苏灯招牌。"
        });
      }

      // 9. Anarnore budget starter
      const anarPick = takeBest("anarnore", (l) => dist2(l.x, l.z, anar?.harbour.x ?? 2551, anar?.harbour.z ?? 2391));
      if (anarPick) {
        const dHarb = Math.round(dist2(anarPick.lot.x, anarPick.lot.z, anar?.harbour.x ?? 2551, anar?.harbour.z ?? 2391));
        cards.push({
          tier: "50~99 银 · 太阳岛入门未售",
          tierCls: "badge-unknown",
          lot: anarPick.lot,
          islandSlug: "anarnore",
          price: anarPick.price,
          title: "太阳岛港口/镇旁性价比副基地",
          why: `距太阳岛港口约 ${dHarb}m，交易税仅 6%（比主岛低 3%），适合预算有限或种咖啡的玩家。`
        });
      }

      return cards;
    }

    function renderAll(): void {
      const lm = stateStore.getLotMarket();
      const syncedAt = stateStore.getMeta().lastSyncAt;

      // Top status banner
      syncBanner.replaceChildren();
      syncBanner.className = lm ? "banner ok" : "banner warn";
      syncBanner.appendChild(
        el("div", { className: "toolbar" },
          el("div", null,
            el("div", {
              className: "banner-title",
              textContent: lm
                ? `已接入实时地块状态（/world/lots）：全服已认领 ${lm.claimed} / ${lm.total} 块 · 剩余可买 ${lm.available} 块`
                : "核心结论：实用买地首选主岛！等待云端同步 /world/lots 实时已认领状态"
            }),
            el("div", {
              className: "small muted",
              textContent: lm
                ? `推荐列表与下方检索器已自动剔除全部已认领地块${syncedAt ? ` · 快照 ${fmtClock(syncedAt)}（${fmtRelativeAgo(syncedAt)}）` : ""}。购买前仍建议在游戏内按 L 键二次核实最新售价。`
                : "艾达商行、Pelendur 仓库、4 大工作台、造船厂与苍火墓窟均集中在主岛 Aldanórë；太阳岛税率 6%。游戏内按 L 键可实时查看地块是否已被认领。"
            })
          ),
          el("span", {
            className: `badge ${lm ? "badge-ready" : "badge-imminent"} mono`,
            textContent: lm ? `可买 ${lm.available} 块` : "待同步"
          })
        )
      );

      // Ownership limit & multiplicity card
      limitCard.replaceChildren();
      limitCard.appendChild(
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "一个人最多可以认领多少块地？有金币就能无限买吗？" }),
          el("span", {
            className: "badge badge-accent mono",
            textContent: lm?.ruleLimit ? `服务端上限：${lm.ruleLimit} 块` : "暂未发现硬性数量上限"
          })
        )
      );
      limitCard.appendChild(
        el("div", {
          className: "small muted",
          textContent: lm?.ruleLimit
            ? `官方接口返回单人认领上限规则为 ${lm.ruleLimit} 块，超出将无法继续认领。`
            : "截至目前，官方更新日志与公开接口均未公布单人认领数量的硬性上限——只要你有足够铜币，即可在主岛与外岛继续认领多块地（社区已实测有玩家跨岛同时持有多块地）。"
        })
      );
      if (lm) {
        limitCard.appendChild(
          el("div", { className: "telemetry-strip" },
            el("div", { className: "metric-card" },
              el("div", { className: "metric-label", textContent: "全服已认领 / 总数" }),
              el("div", { className: "metric-val cooling", style: "font-size:18px;", textContent: `${lm.claimed} / ${lm.total}` }),
              el("div", { className: "metric-sub", textContent: `剩余可买 ${lm.available} 块` })
            ),
            el("div", { className: "metric-card" },
              el("div", { className: "metric-label", textContent: "独立地主人数" }),
              el("div", { className: "metric-val", style: "font-size:18px;", textContent: lm.uniqueOwners > 0 ? `${lm.uniqueOwners} 人` : "接口未返回" }),
              el("div", { className: "metric-sub", textContent: "严格匿名汇总，不存 ID/昵称" })
            ),
            el("div", { className: "metric-card" },
              el("div", { className: "metric-label", textContent: "单人最高持有" }),
              el("div", { className: "metric-val ready", style: "font-size:18px;", textContent: lm.maxLotsPerOwner > 0 ? `${lm.maxLotsPerOwner} 块` : "—" }),
              el("div", { className: "metric-sub", textContent: lm.maxLotsPerOwner > 1 ? "实测支持一人多地" : "暂无多地样本" })
            ),
            el("div", { className: "metric-card" },
              el("div", { className: "metric-label", textContent: "多地块地主数" }),
              el("div", { className: "metric-val imminent", style: "font-size:18px;", textContent: lm.uniqueOwners > 0 ? `${lm.multiLotOwners} 人` : "—" }),
              el("div", { className: "metric-sub", textContent: "持有 ≥ 2 块地的玩家数" })
            )
          )
        );
      }

      // 7-Island table
      islCaption.textContent = lm
        ? `七岛地块与实时剩余总览（全服共 ${lm.total} 块，已认领 ${lm.claimed} 块，剩余 ${lm.available} 块）`
        : `七岛地块与设施总览（官方 CDN 共 ${lotsSnapshot.totalLots} 块，统一规格 28m×28m，价格为社区实测参考）`;
      islTbody.replaceChildren();
      for (const meta of ISLAND_LAND_META) {
        const staticCount = lotsSnapshot.islands[meta.slug]?.length ?? 0;
        const stat = lm?.byIsland[meta.slug];
        const countText = stat
          ? `${stat.total} 块（已售 ${stat.claimed} / 余 ${stat.available}）`
          : `${staticCount} 块`;
        const priceText = stat && stat.minAvailablePrice !== null
          ? `未售最低 ${formatCopperPrice(stat.minAvailablePrice)}${stat.avgAvailablePrice !== null ? ` / 均 ${formatCopperPrice(stat.avgAvailablePrice)}` : ""}`
          : `${meta.avgPrice} / ${meta.minPrice}`;
        const cn = ISLAND_CN[meta.slug] ?? meta.slug;
        islTbody.appendChild(
          el("tr", null,
            el("th", { textContent: `${cn} (${meta.slug})` }),
            el("td", { dataset: { label: "地块 / 剩余" }, className: "mono small", textContent: countText }),
            el("td", { dataset: { label: "最低 / 均价" }, className: "mono small", textContent: priceText }),
            el("td", { dataset: { label: "交易税" }, className: "mono", textContent: meta.tax }),
            el("td", { dataset: { label: "核心设施" }, className: "small", textContent: meta.facilities }),
            el("td", { dataset: { label: "定位" } }, el("span", { className: `badge ${meta.tone}`, textContent: meta.verdict }))
          )
        );
      }

      // Dynamic Recommendations Grid
      recHeading.textContent = lm
        ? "动态推荐（已实时过滤全部已认领地块 · 按 L 键购前复核）"
        : "按预算与玩法精选推荐（等待实时同步后将自动排除已认领地块）";
      recGrid.replaceChildren();
      for (const r of buildRecommendations()) {
        if (!r.lot) {
          recGrid.appendChild(
            el("div", { className: "card", style: "display:grid;gap:6px;align-content:start;opacity:0.78;" },
              el("div", { className: "card-header", style: "margin-bottom:0;" },
                el("span", { className: `badge ${r.tierCls}`, textContent: r.tier }),
                el("span", { className: "badge badge-depleted", textContent: r.soldOutText ?? "已售罄" })
              ),
              el("strong", { className: "mono", textContent: r.title }),
              el("div", { className: "small muted", textContent: r.why })
            )
          );
          continue;
        }
        const lot = r.lot;
        const coordText = `${lot.x}, ${lot.z}`;
        const viewing = selectedLotView?.lot.id === lot.id;
        recGrid.appendChild(
          el("div", {
            className: `card${viewing ? " lot-card-active" : ""}`,
            dataset: { lotId: lot.id },
            style: "display:grid;gap:6px;align-content:start;"
          },
            el("div", { className: "card-header", style: "margin-bottom:0;" },
              el("span", { className: `badge ${r.tierCls}`, textContent: r.tier }),
              el("span", {
                className: `badge ${lm ? "badge-ready" : "badge-imminent"} mono`,
                textContent: lm ? "✅ 实时可认领" : "⏳ 待同步核实"
              })
            ),
            el("strong", { className: "mono", textContent: `${lot.id} · ${r.title}` }),
            el("div", { className: "small mono", style: "font-weight:700;color:var(--accent);", textContent: `参考/实时价：${formatCopperPrice(r.price)} · 海拔 ${lot.y}m` }),
            el("div", { className: "small muted", textContent: r.why }),
            el("div", { className: "toolbar", style: "margin-top:4px;" },
              el("span", { className: "small mono muted", textContent: `(${coordText})` }),
              el("div", { className: "btn-group" },
                el("button", {
                  type: "button",
                  className: `btn sm${viewing ? " active" : ""}`,
                  textContent: viewing ? "正在地图中查看" : "在地图中查看",
                  onclick: () => openLotMap(r.islandSlug, lot, r.title)
                }),
                el("button", {
                  type: "button",
                  className: "btn sm primary",
                  textContent: "复制坐标",
                  onclick: async () => {
                    const ok = await copyToClipboard(coordText);
                    ctx.showToast(ok ? `已复制 ${lot.id} 坐标：${coordText}` : coordText, ok ? "ok" : "warn");
                  }
                })
              )
            )
          )
        );
      }

      if (selectedLotView) {
        const latest = islandLots(selectedLotView.islandSlug).find((l) => l.id === selectedLotView?.lot.id) ?? selectedLotView.lot;
        selectedLotView = { ...selectedLotView, lot: latest };
        lotMapCard.hidden = false;
        renderLotMap(lotMapCard, {
          islandSlug: selectedLotView.islandSlug,
          lot: latest,
          lots: islandLots(selectedLotView.islandSlug),
          title: selectedLotView.title,
          claimed: stateStore.isLotClaimed(latest),
          priceLabel: `参考/实时价：${formatCopperPrice(stateStore.getLotPrice(latest))}`
        }, {
          onClose: closeLotMap,
          onCopy: async (coordText) => {
            const ok = await copyToClipboard(coordText);
            ctx.showToast(ok ? `已复制 ${latest.id} 坐标：${coordText}` : coordText, ok ? "ok" : "warn");
          }
        });
      } else {
        lotMapCard.hidden = true;
      }

      renderLots();
    }

    function renderLots(): void {
      const lm = stateStore.getLotMarket();
      const pool: Array<LotEntry & { islandSlug: string; claimed: boolean; price: number | null; distHub: number; distMine: number | null }> = [];
      const slugs = islandFilter === "all" ? Object.keys(lotsSnapshot.islands) : [islandFilter];
      for (const slug of slugs) {
        const isl = worldData.byIslandSlug.get(slug);
        const hx = slug === "aldanore" ? cityX : isl?.harbour.x ?? 0;
        const hz = slug === "aldanore" ? cityZ : isl?.harbour.z ?? 0;
        for (const l of lotsSnapshot.islands[slug] ?? []) {
          if (query && !l.id.toLowerCase().includes(query)) continue;
          const m = stateStore.getLotMarketEntry(l);
          if (claimFilter === "available" && m.claimed) continue;
          if (claimFilter === "claimed" && !m.claimed) continue;
          const distHub = slug === "aldanore"
            ? dist2(l.x, l.z, cityX, cityZ) + dist2(l.x, l.z, harbX, harbZ) * 0.5
            : dist2(l.x, l.z, hx, hz);
          pool.push({
            ...l,
            islandSlug: slug,
            claimed: m.claimed,
            price: m.price,
            distHub,
            distMine: nearestMineDist(slug, l.x, l.z)
          });
        }
      }

      if (sortBy === "hub") pool.sort((a, b) => a.distHub - b.distHub);
      else if (sortBy === "price-asc") pool.sort((a, b) => (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER));
      else if (sortBy === "price-desc") pool.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
      else if (sortBy === "catacomb") pool.sort((a, b) => dist2(a.x, a.z, pfX, pfZ) - dist2(b.x, b.z, pfX, pfZ));
      else if (sortBy === "airfield") pool.sort((a, b) => dist2(a.x, a.z, airX, airZ) - dist2(b.x, b.z, airX, airZ));
      else if (sortBy === "elevation") pool.sort((a, b) => b.y - a.y);
      else pool.sort((a, b) => (a.distMine ?? 99999) - (b.distMine ?? 99999));

      const top = pool.slice(0, 30);
      lotCountSpan.textContent = `匹配 ${pool.length} 块（显示前 ${top.length} 条）`;
      lotTbody.replaceChildren();
      if (top.length === 0) {
        lotTbody.appendChild(el("tr", null, el("td", { colSpan: "7", className: "small muted", textContent: "无匹配地块。" })));
        return;
      }

      for (const l of top) {
        const cn = ISLAND_CN[l.islandSlug] ?? l.islandSlug;
        const coordText = `${l.x}, ${l.z}`;
        const isl = worldData.byIslandSlug.get(l.islandSlug);
        const hDist = Math.round(dist2(l.x, l.z, isl?.harbour.x ?? 0, isl?.harbour.z ?? 0));
        const pfDist = l.islandSlug === "aldanore" ? `${Math.round(dist2(l.x, l.z, pfX, pfZ))}m` : "跨岛";
        const mDist = l.distMine !== null ? `${Math.round(l.distMine)}m` : "无矿道";
        const statusBadge = l.claimed
          ? el("span", { className: "badge badge-depleted", textContent: "🔒 已认领" })
          : lm
            ? el("span", { className: "badge badge-ready", textContent: "✅ 可认领" })
            : el("span", { className: "badge badge-unknown", textContent: "待同步" });
        lotTbody.appendChild(
          el("tr", { className: l.claimed ? "row-depleted" : "" },
            el("th", { textContent: l.id }),
            el("td", { dataset: { label: "岛屿" }, className: "small", textContent: cn }),
            el("td", { dataset: { label: "实时售价 / 状态" } },
              el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" },
                statusBadge,
                el("span", { className: "mono small", textContent: formatCopperPrice(l.price) })
              )
            ),
            el("td", { dataset: { label: "坐标 / 海拔" }, className: "mono small", textContent: `(${coordText}) · ${l.y}m` }),
            el("td", { dataset: { label: "距港口" }, className: "mono small", textContent: `${hDist}m` }),
            el("td", { dataset: { label: "距矿洞 / 墓窟" }, className: "mono small", textContent: `矿 ${mDist} · 窟 ${pfDist}` }),
            el("td", { dataset: { label: "操作" } },
              el("div", { className: "btn-group" },
                el("button", {
                  type: "button",
                  className: `btn sm${selectedLotView?.lot.id === l.id ? " active" : ""}`,
                  textContent: selectedLotView?.lot.id === l.id ? "查看中" : "在地图中查看",
                  onclick: () => openLotMap(l.islandSlug, l)
                }),
                el("button", {
                  type: "button",
                  className: "btn sm",
                  textContent: "复制坐标",
                  onclick: async () => {
                    const ok = await copyToClipboard(coordText);
                    ctx.showToast(ok ? `已复制 ${l.id} 坐标：${coordText}` : coordText, ok ? "ok" : "warn");
                  }
                })
              )
            )
          )
        );
      }
    }

    islandSel.addEventListener("change", () => { islandFilter = islandSel.value; renderLots(); });
    claimSel.addEventListener("change", () => { claimFilter = claimSel.value as typeof claimFilter; renderLots(); });
    sortSel.addEventListener("change", () => { sortBy = sortSel.value as typeof sortBy; renderLots(); });
    searchInput.addEventListener("input", () => { query = searchInput.value.trim().toLowerCase(); renderLots(); });

    const explorerCard = el("div", { className: "card", style: "display:grid;gap:10px;" },
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("h2", { className: "card-title", textContent: "682 块真实地块检索器（默认仅显示未认领）" }),
        lotCountSpan
      ),
      el("div", { className: "toolbar" },
        el("div", { className: "btn-group" }, islandSel, claimSel, sortSel),
        searchInput
      ),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": "地块检索结果" },
        el("table", null,
          el("thead", null,
            el("tr", null,
              el("th", { textContent: "编号" }),
              el("th", { textContent: "岛屿" }),
              el("th", { textContent: "实时售价 / 状态" }),
              el("th", { textContent: "坐标 / 海拔" }),
              el("th", { textContent: "距港口" }),
              el("th", { textContent: "距矿洞 / 墓窟" }),
              el("th", { textContent: "操作" })
            )
          ),
          lotTbody
        )
      )
    );
    root.appendChild(explorerCard);

    renderAll();
    return {
      onStateChange: renderAll,
      onShow: renderAll
    };
  }
};
