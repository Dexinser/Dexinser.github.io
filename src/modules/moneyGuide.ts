import { ADA_ITEMS, ECONOMY_RULES, MONEY_ROUTES, type AdaCategory } from "../data/economyData";
import {
  CRAFT_RECIPES,
  DEFAULT_BASE_PRICES,
  evaluateCraftArbitrage
} from "../services/craftProfitCore.mjs";
import type { CraftArbitrageRow, CraftBasePrices } from "../services/craftProfitCore";
import { stateStore } from "../services/stateStore";
import type { AtlasModule, WaresItemQuote } from "../types/world";
import { el, fmtClock, fmtRelativeAgo } from "../utils/dom";

const SHOP_NAMES: Record<string, string> = {
  "oceanside-store": "主岛海滨商行"
};

const SHOP_ITEM_NAMES: Record<string, string> = {
  hemp_seed: "亚麻种子（造船刚需）",
  coffee_seed: "咖啡生种子",
  rubber: "生胶"
};

const CUSTOM_PRICES_KEY = "v2ex_world_atlas_custom_prices_v1";
const DAILY_ADA_PRICES_KEY = "v2ex_world_atlas_daily_ada_prices_v1";

interface CustomPriceOverride {
  priceText?: string;
  adaPrice?: number | null;
  note?: string;
}

interface DailyAdaPriceState {
  basePrices: Partial<CraftBasePrices>;
  productPrices: Record<string, number | null>;
  freeWildHemp: boolean;
}

function loadDailyAdaPrices(): DailyAdaPriceState {
  try {
    const raw = localStorage.getItem(DAILY_ADA_PRICES_KEY);
    if (!raw) return { basePrices: {}, productPrices: {}, freeWildHemp: true };
    const parsed = JSON.parse(raw) as Partial<DailyAdaPriceState>;
    return {
      basePrices: parsed.basePrices && typeof parsed.basePrices === "object" ? parsed.basePrices : {},
      productPrices: parsed.productPrices && typeof parsed.productPrices === "object" ? parsed.productPrices : {},
      freeWildHemp: typeof parsed.freeWildHemp === "boolean" ? parsed.freeWildHemp : true
    };
  } catch {
    return { basePrices: {}, productPrices: {}, freeWildHemp: true };
  }
}

function saveDailyAdaPrices(state: DailyAdaPriceState): void {
  try {
    localStorage.setItem(DAILY_ADA_PRICES_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

function lookupWaresBuy(items: Record<string, WaresItemQuote> | undefined, keys: string[]): number | null {
  if (!items) return null;
  for (const k of keys) {
    const direct = items[k];
    if (direct && typeof direct.buy === "number" && Number.isFinite(direct.buy) && direct.buy >= 0) {
      return direct.buy;
    }
    const lower = k.toLowerCase();
    for (const [ik, quote] of Object.entries(items)) {
      if (ik.toLowerCase() === lower && quote && typeof quote.buy === "number" && Number.isFinite(quote.buy) && quote.buy >= 0) {
        return quote.buy;
      }
    }
  }
  return null;
}

function loadOverrides(): Record<string, CustomPriceOverride> {
  try {
    const raw = localStorage.getItem(CUSTOM_PRICES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, CustomPriceOverride>) : {};
  } catch {
    return {};
  }
}

function saveOverrides(map: Record<string, CustomPriceOverride>): void {
  try {
    localStorage.setItem(CUSTOM_PRICES_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

function fmtCopperSilver(copper: number): string {
  const rounded = Math.round(copper * 100) / 100;
  const s = Math.floor(rounded / 100);
  const c = Math.round((rounded - s * 100) * 100) / 100;
  if (s > 0) return `${s} 银 ${c} 铜（共 ${rounded} 铜）`;
  return `${rounded} 铜`;
}

const TAG_META = {
  recommended: { cls: "badge-ready", text: "推荐" },
  avoid: { cls: "badge-danger", text: "勿直卖" },
  dynamic: { cls: "badge-imminent", text: "波动/稀少" },
  intermediate: { cls: "badge-cooling", text: "过渡/中间品" },
  "self-use": { cls: "badge-accent", text: "推荐自饮" }
} as const;

export const moneyGuideModule: AtlasModule = {
  id: "money-guide",
  title: "赚钱攻略",
  description: "WORLD 0.132.11 艾达每日浮动行情、最快赚钱路线与加工收益速算器",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    let categoryFilter: "all" | AdaCategory = "all";
    let searchQuery = "";
    let editingId: string | null = null;
    let overrides = loadOverrides();

    // Intro banner with link back to Ore Tracker
    root.appendChild(
      el("div", { className: "banner ok" },
        el("div", { className: "toolbar" },
          el("div", null,
            el("div", { className: "banner-title", textContent: "结论先行：WORLD 0.132.11 怎么赚最快最稳？" }),
            el("div", {
              className: "small muted",
              textContent: "日常必摸「苍火墓窟双宝箱每 8 小时」（每人独立约 200~350 铜或胆魄）+ 城中 12 株野生麻零成本采集；搬砖稳赚首选「森林岛烧炭」（180~250 铜/h）或「清泉岛割胶卖生胶」，大船错峰走「冰岛+火岛三角挖矿」（峰值 500~1,000 铜/h）。自 0.132.11 起海滨商行全量陈列且收购价随游戏日夜每日浮动，以现场为准。"
            })
          ),
          el("div", { className: "btn-group" },
            el("button", {
              type: "button",
              className: "btn sm",
              textContent: "查看墓窟与双宝箱 8h 倒计时",
              onclick: () => ctx.onNavigateModule("catacomb-guide")
            }),
            el("button", {
              type: "button",
              className: "btn sm primary",
              textContent: "前往 120 脉实时冷却图",
              onclick: () => ctx.onNavigateModule("ore-tracker")
            })
          )
        )
      )
    );

    // Top Route Cards
    const routeGrid = el("div", { className: "cards-grid" });
    for (const r of MONEY_ROUTES) {
      const toneClass =
        r.tone === "ok"
          ? "badge-ready"
          : r.tone === "accent"
            ? "badge-accent"
            : r.tone === "danger"
              ? "badge-danger"
              : "badge-imminent";
      const stepList = el("ol", { className: "small", style: "margin:4px 0 0;padding-inline-start:18px;display:grid;gap:3px;" },
        ...r.steps.map((s) => el("li", { textContent: s }))
      );
      const tipBox = el("div", { className: "small muted", style: "margin-top:4px;border-top:1px solid var(--border);padding-top:6px;" },
        ...r.tips.map((t) => el("div", { textContent: `• ${t}` }))
      );
      routeGrid.appendChild(
        el("div", { className: "card", style: "display:grid;gap:6px;align-content:start;" },
          el("div", { className: "card-header", style: "margin-bottom:0;" },
            el("span", { className: `badge ${toneClass}`, textContent: r.rank }),
            el("span", { className: "mono small", style: "font-weight:700;", textContent: r.hourlyRange })
          ),
          el("h2", { className: "card-title", textContent: r.title }),
          el("div", { className: "small muted", textContent: r.risk }),
          el("p", { className: "small", style: "margin:0;", textContent: r.summary }),
          stepList,
          tipBox
        )
      );
    }
    root.appendChild(routeGrid);

    // Live Seaside Store stock & prices card (synced from /world/shop)
    const liveShopMeta = el("span", { className: "small muted", textContent: "随云端每 6 分钟自动刷新" });
    const liveShopBody = el("div", { style: "display:grid;gap:8px;" });
    root.appendChild(
      el("div", { className: "card", style: "display:grid;gap:8px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "海滨商行实时行情与货架（/world/shop）" }),
          liveShopMeta
        ),
        liveShopBody
      )
    );

    function renderLiveShop(): void {
      liveShopBody.replaceChildren();
      const shop = stateStore.getWorldServices()?.shop;
      if (!shop) {
        liveShopBody.appendChild(el("div", { className: "small muted", textContent: "暂无实时商行数据，等待下一次云端同步后自动显示。" }));
        return;
      }

      if (shop.restockHour !== null) {
        liveShopMeta.textContent = `游戏内补货时刻：${shop.restockHour.toFixed(2)}h · 随云端每 6 分钟自动更新`;
      }

      const priceEntries = Object.entries(shop.prices || {});
      if (priceEntries.length > 0) {
        const priceRow = el("div", { className: "btn-group" });
        for (const [k, price] of priceEntries) {
          priceRow.appendChild(
            el("span", {
              className: "badge badge-accent mono",
              textContent: `${SHOP_ITEM_NAMES[k] ?? k}：${price} 铜`
            })
          );
        }
        liveShopBody.appendChild(priceRow);
      }

      const storeEntries = Object.entries(shop.shops || {});
      if (storeEntries.length > 0) {
        const storeGrid = el("div", { className: "cards-grid" });
        for (const [storeId, stat] of storeEntries) {
          const storeTitle = SHOP_NAMES[storeId] ?? storeId;
          const groupText = Object.entries(stat.shelfGroups || {})
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([g, c]) => `${g}×${c}`)
            .join(" · ");
          const soldBadge =
            stat.soldCount === 0
              ? el("span", { className: "badge badge-ready", textContent: "现货充足（未售空）" })
              : el("span", { className: "badge badge-imminent mono", textContent: `已售空 ${stat.soldCount} 格` });
          const lastSoldText = stat.newestSoldAt
            ? `最近售空：${fmtClock(stat.newestSoldAt * 1000)}（${fmtRelativeAgo(stat.newestSoldAt * 1000)}）`
            : "暂无售空记录";
          storeGrid.appendChild(
            el("div", { className: "metric-card", style: "gap:4px;" },
              el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;" },
                el("strong", { className: "small", textContent: storeTitle }),
                soldBadge
              ),
              el("div", { className: "small muted mono", textContent: lastSoldText }),
              groupText ? el("div", { className: "small muted mono", textContent: `货架分布：${groupText}` }) : null
            )
          );
        }
        liveShopBody.appendChild(storeGrid);
      }
    }

    // Economy rules strip
    const rulesStrip = el("div", { className: "telemetry-strip" });
    for (const rule of ECONOMY_RULES) {
      rulesStrip.appendChild(
        el("div", { className: "metric-card" },
          el("div", { className: "metric-label", textContent: rule.label }),
          el("div", { className: "mono", style: "font-size:13.5px;font-weight:700;margin-top:2px;", textContent: rule.value }),
          el("div", { className: "metric-sub", textContent: rule.detail })
        )
      );
    }
    root.appendChild(rulesStrip);

    // Ada Daily Craft Arbitrage Comparator (Lantern vs Iron Goods vs Tent vs Charcoal)
    let dailyState = loadDailyAdaPrices();
    const arbCard = el("div", { className: "card", style: "display:grid;gap:10px;" });
    const waresSourceBadge = el("span", { className: "badge badge-unknown", textContent: "等待行情" });
    const waresNoticeEl = el("div", { className: "small muted", style: "padding:8px 10px;border-radius:var(--radius-sm);background:var(--surface-2);" });
    const arbSummaryStrip = el("div", { className: "telemetry-strip" });
    const arbTbody = el("tbody");

    const inBaseIron = el("input", { id: "arb-base-iron", className: "input mono", type: "number", min: 0, max: 999, step: "0.5" });
    const inBaseHemp = el("input", { id: "arb-base-hemp", className: "input mono", type: "number", min: 0, max: 999, step: "0.5" });
    const inBaseLog = el("input", { id: "arb-base-log", className: "input mono", type: "number", min: 0, max: 999, step: "0.5" });

    const btnWildHempFree = el("button", { type: "button", className: "btn sm" });
    const btnWildHempPaid = el("button", { type: "button", className: "btn sm" });

    interface ArbRowDom {
      breakEvenEl: HTMLElement;
      netGainEl: HTMLElement;
      perIronEl: HTMLElement;
      verdictEl: HTMLElement;
      sourceBadgeEl: HTMLElement;
      inputEl: HTMLInputElement;
    }
    const arbRowDoms = new Map<string, ArbRowDom>();

    function resolveEffectiveInputs(): {
      basePrices: CraftBasePrices;
      productPrices: Record<string, number | null>;
      productSource: Record<string, "manual" | "wares" | "default" | "none">;
      waresCount: number;
    } {
      const wares = stateStore.getWorldServices()?.wares;
      const wItems = wares?.items;
      const waresCount = wItems ? Object.keys(wItems).length : 0;

      const waresIron = lookupWaresBuy(wItems, ["iron_ingot", "ironIngot"]);
      const waresHemp = lookupWaresBuy(wItems, ["hemp", "flax"]);
      const waresLog = lookupWaresBuy(wItems, ["log", "wood_log"]);
      const waresCharcoal = lookupWaresBuy(wItems, ["charcoal"]);

      const basePrices: CraftBasePrices = {
        ironIngot: dailyState.basePrices.ironIngot ?? waresIron ?? DEFAULT_BASE_PRICES.ironIngot,
        hemp: dailyState.basePrices.hemp ?? waresHemp ?? DEFAULT_BASE_PRICES.hemp,
        log: dailyState.basePrices.log ?? waresLog ?? DEFAULT_BASE_PRICES.log
      };

      const productPrices: Record<string, number | null> = {};
      const productSource: Record<string, "manual" | "wares" | "default" | "none"> = {};
      for (const r of CRAFT_RECIPES) {
        if (Object.prototype.hasOwnProperty.call(dailyState.productPrices, r.id)) {
          const manualVal = dailyState.productPrices[r.id];
          productPrices[r.id] = manualVal;
          productSource[r.id] = manualVal !== null ? "manual" : "none";
          continue;
        }
        if (r.id === "charcoal_batch" && waresCharcoal !== null) {
          productPrices[r.id] = Math.round(waresCharcoal * 2 * 100) / 100;
          productSource[r.id] = "wares";
          continue;
        }
        const liveBuy = lookupWaresBuy(wItems, r.waresKeys);
        if (liveBuy !== null) {
          productPrices[r.id] = liveBuy;
          productSource[r.id] = "wares";
          continue;
        }
        if (r.defaultPrice !== null) {
          productPrices[r.id] = r.defaultPrice;
          productSource[r.id] = "default";
          continue;
        }
        productPrices[r.id] = null;
        productSource[r.id] = "none";
      }
      return { basePrices, productPrices, productSource, waresCount };
    }

    function renderArbWaresStatus(waresCount: number): void {
      if (waresCount > 0) {
        waresSourceBadge.className = "badge badge-ready mono";
        waresSourceBadge.textContent = `已接入 /world/wares（${waresCount} 项）`;
        waresNoticeEl.textContent = "已自动读取 /world/wares 艾达实时收购价作为默认值；也可直接改写任意格子的今日收价（本地自动保存，优先于自动值）。";
      } else {
        waresSourceBadge.className = "badge badge-imminent";
        waresSourceBadge.textContent = "手动填入 / 等待同步";
        waresNoticeEl.textContent = "当前游戏标签页在线时服务端会返回 409 elsewhere 暂停自动抓取 /world/wares；关掉游戏页后下次 6 分钟同步会自动填入。现在可直接手动输入艾达今日收购价，本地自动保存！";
      }
    }

    function renderVerdictBadges(container: HTMLElement, row: CraftArbitrageRow, bestNetGainId: string | null, bestPerIronId: string | null): void {
      container.replaceChildren();
      if (row.productPrice === null || row.netGain === null) {
        container.appendChild(el("span", { className: "badge badge-cooling", textContent: "待填今日价" }));
        return;
      }
      const isBestNet = row.id === bestNetGainId;
      const isBestIron = row.id === bestPerIronId;
      if (isBestNet) {
        container.appendChild(el("span", { className: "badge badge-ready", textContent: "👑 单件净赚最高" }));
      }
      if (isBestIron) {
        container.appendChild(el("span", { className: "badge badge-accent", textContent: "👑 铁锭单价最高" }));
      }
      if (!isBestNet && !isBestIron) {
        if (row.netGain > 0) {
          container.appendChild(el("span", { className: "badge badge-ready", textContent: "✅ 赚于原料直卖" }));
        } else if (row.netGain === 0) {
          container.appendChild(el("span", { className: "badge badge-unknown", textContent: "⚖️ 持平原料直卖" }));
        } else {
          container.appendChild(el("span", { className: "badge badge-danger", textContent: "⚠️ 低于原料直卖" }));
        }
      }
    }

    function updateArbCellsInPlace(): void {
      const { basePrices, productPrices, productSource, waresCount } = resolveEffectiveInputs();
      renderArbWaresStatus(waresCount);
      const res = evaluateCraftArbitrage({ basePrices, productPrices, freeWildHemp: dailyState.freeWildHemp });
      const byId = new Map(res.rows.map((r) => [r.id, r]));

      btnWildHempFree.className = `btn sm${dailyState.freeWildHemp ? " active" : ""}`;
      btnWildHempFree.textContent = "城中野生麻按 0 铜算（白捡）";
      btnWildHempPaid.className = `btn sm${!dailyState.freeWildHemp ? " active" : ""}`;
      btnWildHempPaid.textContent = `按艾达收价算机会成本（${basePrices.hemp} 铜/麻）`;

      // Update summary strip
      const bestNetRow = res.bestNetGainId ? byId.get(res.bestNetGainId) : null;
      const bestIronRow = res.bestPerIronId ? byId.get(res.bestPerIronId) : null;
      const lanternRow = byId.get("lantern");
      const plateRow = byId.get("iron_plate");
      arbSummaryStrip.replaceChildren(
        el("div", { className: "metric-card" },
          el("div", { className: "metric-label", textContent: "👑 单件净赚最高" }),
          el("div", { className: "mono", style: "font-size:14px;font-weight:700;margin-top:2px;", textContent: bestNetRow ? `${bestNetRow.name}（+${bestNetRow.netGain} 铜）` : "待填今日价" }),
          el("div", { className: "metric-sub", textContent: bestNetRow ? `收价 ${bestNetRow.productPrice} 铜 · 保本 ${bestNetRow.breakEvenPrice} 铜` : "填入艾达今日收价后自动标出" })
        ),
        el("div", { className: "metric-card" },
          el("div", { className: "metric-label", textContent: "👑 铁锭单价最高" }),
          el("div", { className: "mono", style: "font-size:14px;font-weight:700;margin-top:2px;", textContent: bestIronRow ? `${bestIronRow.name}（${bestIronRow.perIronIngot} 铜/锭）` : "待填含铁工艺价" }),
          el("div", { className: "metric-sub", textContent: `直卖铁锭基准 ${basePrices.ironIngot} 铜/锭` })
        ),
        el("div", { className: "metric-card" },
          el("div", { className: "metric-label", textContent: "提灯保本门槛（3铁+1麻）" }),
          el("div", { className: "mono", style: "font-size:14px;font-weight:700;margin-top:2px;", textContent: `${lanternRow?.breakEvenPrice ?? 15} 铜` }),
          el("div", { className: "metric-sub", textContent: dailyState.freeWildHemp ? "当前按野生麻 0 铜计算" : `当前按麻 ${basePrices.hemp} 铜计算` })
        ),
        el("div", { className: "metric-card" },
          el("div", { className: "metric-label", textContent: "纯铁件保本门槛（4铁）" }),
          el("div", { className: "mono", style: "font-size:14px;font-weight:700;margin-top:2px;", textContent: `${plateRow?.breakEvenPrice ?? 20} 铜` }),
          el("div", { className: "metric-sub", textContent: "铁板 / 铁链 / 铁牌均不耗麻" })
        )
      );

      for (const [id, dom] of arbRowDoms.entries()) {
        const row = byId.get(id);
        if (!row) continue;
        dom.breakEvenEl.textContent = `${row.breakEvenPrice} 铜`;
        if (row.productPrice !== null && row.netGain !== null) {
          const sign = row.netGain > 0 ? "+" : "";
          const pct = row.roiPct !== null ? ` (${sign}${row.roiPct}%)` : "";
          dom.netGainEl.textContent = `${sign}${row.netGain} 铜${pct}`;
          dom.netGainEl.style.color = row.netGain > 0 ? "var(--ready)" : row.netGain < 0 ? "var(--danger)" : "var(--muted)";
        } else {
          dom.netGainEl.textContent = "—";
          dom.netGainEl.style.color = "var(--muted)";
        }

        if (row.perIronIngot !== null) {
          dom.perIronEl.textContent = `${row.perIronIngot} 铜/锭`;
        } else if (row.perHemp !== null) {
          dom.perIronEl.textContent = `每麻 ${row.perHemp} 铜`;
        } else {
          dom.perIronEl.textContent = "—";
        }

        renderVerdictBadges(dom.verdictEl, row, res.bestNetGainId, res.bestPerIronId);
        const src = productSource[id];
        dom.sourceBadgeEl.textContent = src === "wares" ? "实时" : src === "manual" ? "手动" : src === "default" ? "参考" : "";
        dom.sourceBadgeEl.hidden = src === "none";
      }
    }

    function renderArbTable(): void {
      const { basePrices, productPrices, productSource, waresCount } = resolveEffectiveInputs();
      renderArbWaresStatus(waresCount);
      inBaseIron.value = String(basePrices.ironIngot);
      inBaseHemp.value = String(basePrices.hemp);
      inBaseLog.value = String(basePrices.log);

      const res = evaluateCraftArbitrage({ basePrices, productPrices, freeWildHemp: dailyState.freeWildHemp });
      arbTbody.replaceChildren();
      arbRowDoms.clear();

      for (const row of res.rows) {
        const src = productSource[row.id];
        const priceInput = el("input", {
          type: "number",
          className: "input mono",
          min: 0,
          max: 9999,
          step: "0.5",
          placeholder: `>${row.breakEvenPrice} 铜赚`,
          value: row.productPrice !== null ? String(row.productPrice) : "",
          "aria-label": `${row.name} 今日艾达收购价`,
          style: "inline-size:108px;"
        });
        const sourceBadgeEl = el("span", {
          className: "badge badge-unknown",
          style: "font-size:11px;",
          textContent: src === "wares" ? "实时" : src === "manual" ? "手动" : src === "default" ? "参考" : ""
        });
        sourceBadgeEl.hidden = src === "none";

        priceInput.addEventListener("input", () => {
          const rawStr = priceInput.value.trim();
          if (rawStr === "") {
            dailyState = { ...dailyState, productPrices: { ...dailyState.productPrices, [row.id]: null } };
          } else {
            const num = Number(rawStr);
            if (Number.isFinite(num) && num >= 0) {
              dailyState = { ...dailyState, productPrices: { ...dailyState.productPrices, [row.id]: num } };
            }
          }
          saveDailyAdaPrices(dailyState);
          updateArbCellsInPlace();
        });

        const breakEvenEl = el("td", { dataset: { label: "保本门槛价" }, className: "mono small", style: "font-weight:700;" });
        const netGainEl = el("td", { dataset: { label: "单件净赚" }, className: "mono small", style: "font-weight:700;" });
        const perIronEl = el("td", { dataset: { label: "每块铁锭折合" }, className: "mono small" });
        const verdictEl = el("div", { className: "btn-group" });

        arbRowDoms.set(row.id, {
          breakEvenEl,
          netGainEl,
          perIronEl,
          verdictEl,
          sourceBadgeEl,
          inputEl: priceInput
        });

        arbTbody.appendChild(
          el("tr", null,
            el("th", null,
              el("div", { textContent: row.name }),
              el("div", { className: "small muted", style: "font-weight:400;", textContent: row.note })
            ),
            el("td", { dataset: { label: "基础原料折算" }, className: "small mono", textContent: row.formulaText }),
            breakEvenEl,
            el("td", { dataset: { label: "今日艾达收价" } },
              el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" }, priceInput, sourceBadgeEl)
            ),
            netGainEl,
            perIronEl,
            el("td", { dataset: { label: "结论" } }, verdictEl)
          )
        );
      }

      updateArbCellsInPlace();
    }

    function onBaseInput(key: keyof CraftBasePrices, inp: HTMLInputElement): void {
      const rawStr = inp.value.trim();
      const num = Number(rawStr);
      const nextBase = { ...dailyState.basePrices };
      if (rawStr !== "" && Number.isFinite(num) && num >= 0) {
        nextBase[key] = num;
      } else {
        delete nextBase[key];
      }
      dailyState = { ...dailyState, basePrices: nextBase };
      saveDailyAdaPrices(dailyState);
      updateArbCellsInPlace();
    }

    inBaseIron.addEventListener("input", () => onBaseInput("ironIngot", inBaseIron));
    inBaseHemp.addEventListener("input", () => onBaseInput("hemp", inBaseHemp));
    inBaseLog.addEventListener("input", () => onBaseInput("log", inBaseLog));

    btnWildHempFree.addEventListener("click", () => {
      dailyState = { ...dailyState, freeWildHemp: true };
      saveDailyAdaPrices(dailyState);
      renderArbTable();
    });
    btnWildHempPaid.addEventListener("click", () => {
      dailyState = { ...dailyState, freeWildHemp: false };
      saveDailyAdaPrices(dailyState);
      renderArbTable();
    });

    arbCard.appendChild(
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("div", { className: "btn-group" },
          el("h2", { className: "card-title", textContent: "⚖️ 艾达今日工艺品套利对比器（提灯 vs 铁板/铁链/铁牌 vs 帐篷 vs 烧炭）" }),
          waresSourceBadge
        ),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "按净利重排",
            onclick: () => renderArbTable()
          }),
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "重置价格",
            onclick: () => {
              dailyState = { basePrices: {}, productPrices: {}, freeWildHemp: dailyState.freeWildHemp };
              saveDailyAdaPrices(dailyState);
              renderArbTable();
              ctx.showToast("已重置今日艾达收价（恢复 /world/wares 与默认参考价）", "info");
            }
          })
        )
      )
    );
    arbCard.appendChild(waresNoticeEl);
    arbCard.appendChild(
      el("div", { className: "toolbar" },
        el("div", { className: "btn-group" }, btnWildHempFree, btnWildHempPaid),
        el("div", { className: "btn-group" },
          el("label", { for: "arb-base-iron", className: "small muted", textContent: "铁锭" }),
          inBaseIron,
          el("label", { for: "arb-base-hemp", className: "small muted", textContent: "麻" }),
          inBaseHemp,
          el("label", { for: "arb-base-log", className: "small muted", textContent: "原木" }),
          inBaseLog
        )
      )
    );
    arbCard.appendChild(arbSummaryStrip);
    arbCard.appendChild(
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": "艾达工艺品套利对比表" },
        el("table", null,
          el("thead", null,
            el("tr", null,
              el("th", { textContent: "工艺品" }),
              el("th", { textContent: "基础原料折算" }),
              el("th", { textContent: "保本门槛价" }),
              el("th", { textContent: "今日艾达收价（可直接输入）" }),
              el("th", { textContent: "单件净赚" }),
              el("th", { textContent: "每块铁锭折合" }),
              el("th", { textContent: "结论徽章" })
            )
          ),
          arbTbody
        )
      )
    );
    root.appendChild(arbCard);

    function refreshWaresSafe(): void {
      renderLiveShop();
      const activeInsideArb = document.activeElement instanceof Node && arbCard.contains(document.activeElement);
      if (activeInsideArb) {
        const { waresCount } = resolveEffectiveInputs();
        renderArbWaresStatus(waresCount);
      } else {
        renderArbTable();
      }
    }

    // Interactive Profit Calculator
    const calcCard = el("div", { className: "card", style: "display:grid;gap:10px;" });
    const inLogs = el("input", { id: "calc-logs", className: "input mono", type: "number", min: 0, max: 9999, value: 60 });
    const inIron = el("input", { id: "calc-iron", className: "input mono", type: "number", min: 0, max: 9999, value: 0 });
    const inGold = el("input", { id: "calc-gold", className: "input mono", type: "number", min: 0, max: 9999, value: 0 });
    const inCoffee = el("input", { id: "calc-coffee", className: "input mono", type: "number", min: 0, max: 999, value: 0 });

    const outRaw = el("div", { className: "metric-val cooling", style: "font-size:17px;" });
    const outProcessed = el("div", { className: "metric-val ready", style: "font-size:17px;" });
    const outFuel = el("div", { className: "metric-val imminent", style: "font-size:17px;" });
    const outUplift = el("div", { className: "metric-val", style: "font-size:17px;" });
    const outDetail = el("div", { className: "small muted" });

    function updateCalc(): void {
      const logs = Math.max(0, Number(inLogs.value) || 0);
      const iron = Math.max(0, Number(inIron.value) || 0);
      const gold = Math.max(0, Number(inGold.value) || 0);
      const coffee = Math.max(0, Number(inCoffee.value) || 0);

      // Raw direct-sell comparison (gold ore unverified raw price, conservatively count 0 for raw compare note)
      const rawTotal = logs * 1 + iron * 1 + coffee * 12;
      // Processed values
      const charcoalVal = logs * 4; // 1 log -> 2 planks -> 2 charcoal @ 2c
      const ironIngotVal = iron * 5;
      const goldIngotVal = gold * 45;
      const coffeeNet = coffee * (12 - 8); // self-roasted ~8c cost vs 12c Ada floor
      const oreCount = iron + gold;
      const fuelCost = oreCount > 0 ? oreCount * 0.125 : 0; // 2 charcoal (4c) per 32 ore
      const processedNet = charcoalVal + ironIngotVal + goldIngotVal + coffee * 12 - fuelCost;
      const gain = processedNet - rawTotal;
      const mult = rawTotal > 0 ? (processedNet / rawTotal).toFixed(2) : "—";

      outRaw.textContent = fmtCopperSilver(rawTotal);
      outProcessed.textContent = fmtCopperSilver(processedNet);
      outFuel.textContent = `${(Math.round(fuelCost * 100) / 100)} 铜`;
      outUplift.textContent = rawTotal > 0 ? `+${Math.round(gain * 100) / 100} 铜 (${mult}×)` : `${Math.round(processedNet)} 铜`;
      outDetail.textContent =
        `拆解：烧炭 ${charcoalVal} 铜 + 铁锭 ${ironIngotVal} 铜 + 金锭 ${goldIngotVal} 铜` +
        (coffee > 0 ? ` + 熟咖啡 ${coffee * 12} 铜（若自种烘焙净利约 ${coffeeNet} 铜，更建议自饮 +25% 移速）` : "") +
        (oreCount > 0 ? ` − 满炉燃料 ${Math.round(fuelCost * 100) / 100} 铜（约需 ${Math.ceil(oreCount / 32)} 炉，耗 ${(oreCount / 16).toFixed(2)} 块木炭）` : "") +
        (gold > 0 ? "（注：原矿对比未计入未核实的金原矿收购价）" : "");
    }

    function applyPreset(logs: number, iron: number, gold: number, coffee: number): void {
      inLogs.value = String(logs);
      inIron.value = String(iron);
      inGold.value = String(gold);
      inCoffee.value = String(coffee);
      updateCalc();
    }

    [inLogs, inIron, inGold, inCoffee].forEach((inp) => inp.addEventListener("input", updateCalc));

    calcCard.appendChild(
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("h2", { className: "card-title", textContent: "加工收益速算器（原卖 vs 加工后）" }),
        el("div", { className: "btn-group" },
          el("button", { type: "button", className: "btn sm", textContent: "新手 40 原木", onclick: () => applyPreset(40, 0, 0, 0) }),
          el("button", { type: "button", className: "btn sm", textContent: "1h 烧炭 60 原木", onclick: () => applyPreset(60, 0, 0, 0) }),
          el("button", { type: "button", className: "btn sm active", textContent: "Vesper 三角满载 (192铁+2金)", onclick: () => applyPreset(0, 192, 2, 0) })
        )
      )
    );
    calcCard.appendChild(
      el("div", { className: "form-grid-2" },
        el("div", { className: "field" }, el("label", { for: "calc-logs", textContent: "原木数量（→2木炭/根）" }), inLogs),
        el("div", { className: "field" }, el("label", { for: "calc-iron", textContent: "铁矿数量（→铁锭 5铜）" }), inIron),
        el("div", { className: "field" }, el("label", { for: "calc-gold", textContent: "金矿数量（→金锭 45铜）" }), inGold),
        el("div", { className: "field" }, el("label", { for: "calc-coffee", textContent: "熟咖啡杯数（艾达锁底 12铜）" }), inCoffee)
      )
    );
    calcCard.appendChild(
      el("div", { className: "telemetry-strip" },
        el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "直接卖原料" }), outRaw),
        el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "加工后净收益" }), outProcessed),
        el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "熔炉燃料成本" }), outFuel),
        el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "加工增益" }), outUplift)
      )
    );
    calcCard.appendChild(outDetail);
    root.appendChild(calcCard);

    // Searchable & Editable Ada Price Table
    const filterToolbar = el("div", { className: "toolbar" });
    const catGroup = el("div", { className: "btn-group" });
    const searchInput = el("input", {
      type: "search",
      className: "input",
      placeholder: "搜物品名 / 备注",
      "aria-label": "搜索艾达收购物品"
    });
    const resetPricesBtn = el("button", {
      type: "button",
      className: "btn sm",
      textContent: "恢复默认价目",
      onclick: () => {
        overrides = {};
        saveOverrides(overrides);
        editingId = null;
        renderTable();
        ctx.showToast("已恢复默认艾达价目表", "info");
      }
    });

    const catOptions: Array<{ id: "all" | AdaCategory; label: string }> = [
      { id: "all", label: "全部" },
      { id: "wood", label: "林木/燃料" },
      { id: "ore", label: "矿产/金属" },
      { id: "farm", label: "种植/采集" },
      { id: "craft", label: "造船/加工" }
    ];

    const catBtns = new Map<string, HTMLButtonElement>();
    for (const c of catOptions) {
      const btn = el("button", {
        type: "button",
        className: `btn sm${c.id === "all" ? " active" : ""}`,
        textContent: c.label,
        onclick: () => {
          categoryFilter = c.id;
          for (const [id, b] of catBtns.entries()) b.classList.toggle("active", id === c.id);
          renderTable();
        }
      });
      catBtns.set(c.id, btn);
      catGroup.appendChild(btn);
    }

    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      renderTable();
    });

    filterToolbar.appendChild(catGroup);
    filterToolbar.appendChild(el("div", { className: "btn-group" }, searchInput, resetPricesBtn));
    root.appendChild(filterToolbar);

    const tableWrap = el("div", {
      tabindex: "0",
      role: "region",
      "aria-labelledby": "ada-table-caption",
      className: "table-wrapper"
    });
    const tableEl = el("table", null,
      el("caption", {
        id: "ada-table-caption",
        textContent: "艾达（Ada）海滨商行收购价与加工增值表（0.132.11 起全量陈列且收购价随游戏日夜每日浮动，以现场价目为准；点「改价」可记录本地当日实价）"
      }),
      el("thead", null,
        el("tr", null,
          el("th", { textContent: "物品" }),
          el("th", { textContent: "分类" }),
          el("th", { textContent: "来源 / 配方" }),
          el("th", { textContent: "艾达收购价" }),
          el("th", { textContent: "折合原材 / 倍率" }),
          el("th", { textContent: "建议" }),
          el("th", { textContent: "说明与操作" })
        )
      )
    );
    const tbody = el("tbody");
    tableEl.appendChild(tbody);
    tableWrap.appendChild(tableEl);
    root.appendChild(tableWrap);

    function renderTable(): void {
      tbody.replaceChildren();
      const rows = ADA_ITEMS.filter((item) => {
        if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
        if (searchQuery) {
          const ov = overrides[item.id];
          const hay = `${item.name} ${item.rawInput} ${item.note} ${ov?.note ?? ""}`.toLowerCase();
          if (!hay.includes(searchQuery)) return false;
        }
        return true;
      });

      if (rows.length === 0) {
        tbody.appendChild(el("tr", null, el("td", { colSpan: "7", className: "muted small", textContent: "没有匹配的物品。" })));
        return;
      }

      for (const item of rows) {
        const ov = overrides[item.id];
        const tag = TAG_META[item.statusTag];
        const displayPrice = ov?.priceText || item.priceText;
        const displayNote = ov?.note !== undefined ? ov.note : item.note;

        if (editingId === item.id) {
          const pInput = el("input", { className: "input mono", type: "text", value: displayPrice, style: "inline-size:130px;" });
          const nInput = el("input", { className: "input", type: "text", value: displayNote, style: "inline-size:100%;min-width:160px;" });
          tbody.appendChild(
            el("tr", null,
              el("th", { textContent: item.name }),
              el("td", { dataset: { label: "分类" }, className: "small muted", textContent: item.categoryLabel }),
              el("td", { dataset: { label: "来源 / 配方" }, className: "small", textContent: item.rawInput }),
              el("td", { dataset: { label: "艾达收购价" } }, pInput),
              el("td", { dataset: { label: "折合 / 倍率" }, className: "mono small", textContent: `${item.equivalentPerRaw} · ${item.multiplier}` }),
              el("td", { dataset: { label: "建议" } }, el("span", { className: `badge ${tag.cls}`, textContent: tag.text })),
              el("td", { dataset: { label: "说明与操作" } },
                el("div", { style: "display:grid;gap:6px;" },
                  nInput,
                  el("div", { className: "btn-group" },
                    el("button", {
                      type: "button",
                      className: "btn sm primary",
                      textContent: "保存",
                      onclick: () => {
                        overrides[item.id] = { priceText: pInput.value.trim() || item.priceText, note: nInput.value.trim() };
                        saveOverrides(overrides);
                        editingId = null;
                        renderTable();
                        ctx.showToast(`已更新「${item.name}」本地参考价`, "ok");
                      }
                    }),
                    el("button", {
                      type: "button",
                      className: "btn sm",
                      textContent: "取消",
                      onclick: () => {
                        editingId = null;
                        renderTable();
                      }
                    })
                  )
                )
              )
            )
          );
          continue;
        }

        tbody.appendChild(
          el("tr", null,
            el("th", { textContent: item.name }),
            el("td", { dataset: { label: "分类" }, className: "small muted", textContent: item.categoryLabel }),
            el("td", { dataset: { label: "来源 / 配方" }, className: "small", textContent: item.rawInput }),
            el("td", { dataset: { label: "艾达收购价" }, className: "mono", style: "font-weight:700;" },
              displayPrice,
              ov ? el("span", { className: "badge badge-accent", style: "margin-inline-start:6px;", textContent: "已改" }) : null
            ),
            el("td", { dataset: { label: "折合 / 倍率" }, className: "mono small", textContent: `${item.equivalentPerRaw} (${item.multiplier})` }),
            el("td", { dataset: { label: "建议" } }, el("span", { className: `badge ${tag.cls}`, textContent: tag.text })),
            el("td", { dataset: { label: "说明与操作" } },
              el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;" },
                el("span", { className: "small", textContent: displayNote }),
                el("button", {
                  type: "button",
                  className: "btn sm",
                  textContent: "改价",
                  onclick: () => {
                    editingId = item.id;
                    renderTable();
                  }
                })
              )
            )
          )
        );
      }
    }

    renderLiveShop();
    renderArbTable();
    updateCalc();
    renderTable();

    return {
      onStateChange: refreshWaresSafe,
      onShow: refreshWaresSafe
    };
  }
};
