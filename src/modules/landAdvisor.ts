import lotsSnapshotRaw from "../data/lotsSnapshot.json";
import { ISLAND_CN } from "../components/tunnelChart";
import { worldData } from "../services/worldData";
import type { AtlasModule, LotEntry, LotsSnapshot } from "../types/world";
import { copyToClipboard, el } from "../utils/dom";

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

interface RecommendedLot {
  tier: string;
  tierCls: string;
  id: string;
  islandSlug: string;
  x: number;
  z: number;
  y: number;
  title: string;
  why: string;
}

const RECOMMENDED_LOTS: RecommendedLot[] = [
  { tier: "1~2 金 · 综合地王", tierCls: "badge-ready", id: "aldanore-l470", islandSlug: "aldanore", x: 14, z: 794.9, y: 11.5, title: "主城/港口/墓窟/T4 四向黄金十字", why: "距主城中心仅 223m、港口/出生点 457m、苍火墓窟 461m、T4 矿洞 365m。存货、卖艾达、刷 Boss、搭帐篷和挂招牌全能兼顾，1 金出头预算最推荐！" },
  { tier: "1~2 金 · 矿工优选", tierCls: "badge-ready", id: "aldanore-l484", islandSlug: "aldanore", x: 390.6, z: 920.5, y: 6.5, title: "T4 门户最近黄金位（l474 同优）", why: "距 T4 洞口仅 60m、主城 327m、港口 589m。进出主城和刷矿路线极短，旁边 aldanore-l474（距 T4 61m）是最佳平替。" },
  { tier: "1~2 金 · 刷本优选", tierCls: "badge-catacomb", id: "aldanore-l472", islandSlug: "aldanore", x: -448.2, z: 738.5, y: 7.2, title: "苍火墓窟正南前哨", why: "距苍火墓窟入口仅 117m！适合搭 Thole 7 人语音帐篷组队集结、挂矿井井架招牌，打 Boss 补给极近。" },
  { tier: "高预算 · 招牌曝光", tierCls: "badge-accent", id: "aldanore-l286", islandSlug: "aldanore", x: 641.4, z: 849.2, y: 3.8, title: "飞艇场人流门户（l283 同优）", why: "主岛 ↔ 太阳岛飞艇起降场（鲸背草坪）正北门户，距 T4 仅 270m。未来想做苏灯/铁索屏广告招牌或市集摆摊，这里是天然流量口。" },
  { tier: "2.5~5 金 · 绝版稀缺", tierCls: "badge-danger", id: "tol-lome-l1", islandSlug: "tol-lome", x: 2423.8, z: -2946.2, y: 6.9, title: "暮之岛绝版双子地（全图仅 2 块）", why: "全服仅 tol-lome-l1 和 l2 两块地，均价 4 金 95 银。几乎没有实用补给功能，纯粹是身份象征与长期稀缺收藏。" },
  { tier: "2.5~5 金 · 矿业顶流", tierCls: "badge-danger", id: "helkanore-l5", islandSlug: "helkanore", x: -4157.7, z: -1508.5, y: 6.2, title: "冰岛最贴近 T4/T2 地块（全岛仅 5 块）", why: "冰之地 5 块地均价 4 金 85 银，l5 是离冰岛 T4（131m）/ T2（239m）最近的私人地块！适合财力雄厚、想建外岛据点的玩家。" },
  { tier: "高预算 · 全景地标", tierCls: "badge-imminent", id: "aldanore-l457", islandSlug: "aldanore", x: 591.4, z: -216.6, y: 56.2, title: "主岛最高海拔海景山顶", why: "海拔 56.2m 全岛地块第一高，视野开阔，适合建个人观景台、竖起夜透苏灯招牌。" },
  { tier: "50~99 银 · 高性价比", tierCls: "badge-unknown", id: "anarnore-l156", islandSlug: "anarnore", x: 2551, z: 2391.6, y: 6.4, title: "太阳岛 Mareta 镇旁最低价区", why: "全图最便宜岛屿，距 Mareta 镇仅 380m、港口 497m，交易税仅 6%（比主岛低 3%），预算紧张时当副岛基地很划算。" }
];

function dist2(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x1 - x2, z1 - z2);
}

export const landAdvisorModule: AtlasModule = {
  id: "land-advisor",
  title: "买地选址",
  description: "七岛 682 块真实地块数据对比、NPC 分布分析与按预算最优推荐",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    // Key answer banner
    root.appendChild(
      el("div", { className: "banner ok" },
        el("div", { className: "banner-title", textContent: "核心结论：总共 7 座岛（682 块 28m×28m 地块）——实用买地首选「主岛」！" }),
        el("div", { className: "small muted" },
          "艾达商行（卖货）、Pelendur 仓库（扩包存物）、4 大工作台、造船厂、苍火墓窟、响堂剧院全部集中在主岛 Aldanórë；太阳岛只有 Mareta 镇和劳夫咖啡馆（交易税 6%），其余外岛均无固定艾达/仓库 NPC。所以只要你是为了实用、交易、组队社交或挂招牌，首选主岛；有 3~5 金多余预算再考虑冰岛/暮岛绝版收藏！提示：游戏内按 L 键可实时查看对应地块是否已被认领及当前售价。"
        )
      )
    );

    // 7-Island comparison table
    const islTableWrap = el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": "七岛地块与设施对比" });
    const islTbody = el("tbody");
    for (const meta of ISLAND_LAND_META) {
      const count = lotsSnapshot.islands[meta.slug]?.length ?? 0;
      const cn = ISLAND_CN[meta.slug] ?? meta.slug;
      islTbody.appendChild(
        el("tr", null,
          el("th", { textContent: `${cn} (${meta.slug})` }),
          el("td", { dataset: { label: "地块数" }, className: "mono", textContent: `${count} 块` }),
          el("td", { dataset: { label: "均价 / 起价" }, className: "mono small", textContent: `${meta.avgPrice} / ${meta.minPrice}` }),
          el("td", { dataset: { label: "交易税" }, className: "mono", textContent: meta.tax }),
          el("td", { dataset: { label: "核心设施" }, className: "small", textContent: meta.facilities }),
          el("td", { dataset: { label: "定位" } }, el("span", { className: `badge ${meta.tone}`, textContent: meta.verdict }))
        )
      );
    }
    islTableWrap.appendChild(
      el("table", null,
        el("caption", { textContent: `七岛地块与设施总览（官方 CDN 共 ${lotsSnapshot.totalLots} 块，统一规格 28m×28m，价格为社区实测参考）` }),
        el("thead", null,
          el("tr", null,
            el("th", { textContent: "岛屿" }),
            el("th", { textContent: "地块数" }),
            el("th", { textContent: "社区均价 / 起价" }),
            el("th", { textContent: "交易税" }),
            el("th", { textContent: "核心设施与 NPC" }),
            el("th", { textContent: "选址定位" })
          )
        ),
        islTbody
      )
    );
    root.appendChild(islTableWrap);

    // Tiered Recommended Lots Cards
    const recGrid = el("div", { className: "cards-grid" });
    for (const r of RECOMMENDED_LOTS) {
      const coordText = `${r.x}, ${r.z}`;
      recGrid.appendChild(
        el("div", { className: "card", style: "display:grid;gap:6px;align-content:start;" },
          el("div", { className: "card-header", style: "margin-bottom:0;" },
            el("span", { className: `badge ${r.tierCls}`, textContent: r.tier }),
            el("span", { className: "mono small muted", textContent: `海拔 ${r.y}m` })
          ),
          el("strong", { className: "mono", textContent: `${r.id} · ${r.title}` }),
          el("div", { className: "small muted", textContent: r.why }),
          el("div", { className: "toolbar", style: "margin-top:4px;" },
            el("span", { className: "small mono muted", textContent: `(${coordText})` }),
            el("button", {
              type: "button",
              className: "btn sm primary",
              textContent: "复制坐标",
              onclick: async () => {
                const ok = await copyToClipboard(coordText);
                ctx.showToast(ok ? `已复制 ${r.id} 坐标：${coordText}` : coordText, ok ? "ok" : "warn");
              }
            })
          )
        )
      );
    }
    root.appendChild(
      el("div", { style: "display:grid;gap:8px;" },
        el("h2", { className: "card-title", style: "padding-inline:2px;", textContent: "按预算与玩法精选推荐（按 L 键在游戏内核实未售状态）" }),
        recGrid
      )
    );

    // Interactive 682-Lot Explorer
    let islandFilter = "aldanore";
    let sortBy: "hub" | "catacomb" | "mine" | "airfield" | "elevation" = "hub";
    let query = "";

    const alda = worldData.byIslandSlug.get("aldanore");
    const cityX = worldData.snapshot.city?.area.x ?? 75.6;
    const cityZ = worldData.snapshot.city?.area.z ?? 1009;
    const harbX = alda?.harbour.x ?? -106.7;
    const harbZ = alda?.harbour.z ?? 1235.7;
    const pfX = -415;
    const pfZ = 626;
    const airX = 820;
    const airZ = 1180;

    const islandSel = el("select", { className: "input", "aria-label": "筛选岛屿" },
      el("option", { value: "all", textContent: `全部七岛 (${lotsSnapshot.totalLots})` }),
      ...worldData.islands.map((isl) =>
        el("option", { value: isl.slug, textContent: `${ISLAND_CN[isl.slug] ?? isl.name} (${lotsSnapshot.islands[isl.slug]?.length ?? 0})` })
      )
    );
    islandSel.value = islandFilter;

    const sortSel = el("select", { className: "input", "aria-label": "排序偏好" },
      el("option", { value: "hub", textContent: "距本岛港口/主城最近" }),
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

    function renderLots(): void {
      const pool: Array<LotEntry & { islandSlug: string; distHub: number; distMine: number | null }> = [];
      const slugs = islandFilter === "all" ? Object.keys(lotsSnapshot.islands) : [islandFilter];
      for (const slug of slugs) {
        const isl = worldData.byIslandSlug.get(slug);
        const hx = slug === "aldanore" ? cityX : isl?.harbour.x ?? 0;
        const hz = slug === "aldanore" ? cityZ : isl?.harbour.z ?? 0;
        for (const l of lotsSnapshot.islands[slug] ?? []) {
          if (query && !l.id.toLowerCase().includes(query)) continue;
          const distHub = slug === "aldanore"
            ? dist2(l.x, l.z, cityX, cityZ) + dist2(l.x, l.z, harbX, harbZ) * 0.5
            : dist2(l.x, l.z, hx, hz);
          pool.push({ ...l, islandSlug: slug, distHub, distMine: nearestMineDist(slug, l.x, l.z) });
        }
      }

      if (sortBy === "hub") pool.sort((a, b) => a.distHub - b.distHub);
      else if (sortBy === "catacomb") pool.sort((a, b) => dist2(a.x, a.z, pfX, pfZ) - dist2(b.x, b.z, pfX, pfZ));
      else if (sortBy === "airfield") pool.sort((a, b) => dist2(a.x, a.z, airX, airZ) - dist2(b.x, b.z, airX, airZ));
      else if (sortBy === "elevation") pool.sort((a, b) => b.y - a.y);
      else pool.sort((a, b) => (a.distMine ?? 99999) - (b.distMine ?? 99999));

      const top = pool.slice(0, 30);
      lotCountSpan.textContent = `匹配 ${pool.length} 块（显示前 ${top.length} 条）`;
      lotTbody.replaceChildren();
      if (top.length === 0) {
        lotTbody.appendChild(el("tr", null, el("td", { colSpan: "6", className: "small muted", textContent: "无匹配地块。" })));
        return;
      }

      for (const l of top) {
        const cn = ISLAND_CN[l.islandSlug] ?? l.islandSlug;
        const coordText = `${l.x}, ${l.z}`;
        const isl = worldData.byIslandSlug.get(l.islandSlug);
        const hDist = Math.round(dist2(l.x, l.z, isl?.harbour.x ?? 0, isl?.harbour.z ?? 0));
        const pfDist = l.islandSlug === "aldanore" ? `${Math.round(dist2(l.x, l.z, pfX, pfZ))}m` : "跨岛";
        const mDist = l.distMine !== null ? `${Math.round(l.distMine)}m` : "无矿道";
        lotTbody.appendChild(
          el("tr", null,
            el("th", { textContent: l.id }),
            el("td", { dataset: { label: "岛屿" }, className: "small", textContent: cn }),
            el("td", { dataset: { label: "坐标 / 海拔" }, className: "mono small", textContent: `(${coordText}) · ${l.y}m` }),
            el("td", { dataset: { label: "距港口" }, className: "mono small", textContent: `${hDist}m` }),
            el("td", { dataset: { label: "距矿洞 / 墓窟" }, className: "mono small", textContent: `矿 ${mDist} · 窟 ${pfDist}` }),
            el("td", { dataset: { label: "操作" } },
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
        );
      }
    }

    islandSel.addEventListener("change", () => { islandFilter = islandSel.value; renderLots(); });
    sortSel.addEventListener("change", () => { sortBy = sortSel.value as typeof sortBy; renderLots(); });
    searchInput.addEventListener("input", () => { query = searchInput.value.trim().toLowerCase(); renderLots(); });

    const explorerCard = el("div", { className: "card", style: "display:grid;gap:10px;" },
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("h2", { className: "card-title", textContent: "682 块真实地块检索器" }),
        lotCountSpan
      ),
      el("div", { className: "toolbar" },
        el("div", { className: "btn-group" }, islandSel, sortSel),
        searchInput
      ),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": "地块检索结果" },
        el("table", null,
          el("thead", null,
            el("tr", null,
              el("th", { textContent: "编号" }),
              el("th", { textContent: "岛屿" }),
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

    renderLots();
  }
};
