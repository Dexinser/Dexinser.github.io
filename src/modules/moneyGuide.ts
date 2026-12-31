import { ADA_ITEMS, ECONOMY_RULES, MONEY_ROUTES, type AdaCategory } from "../data/economyData";
import { stateStore } from "../services/stateStore";
import type { AtlasModule } from "../types/world";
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

interface CustomPriceOverride {
  priceText?: string;
  adaPrice?: number | null;
  note?: string;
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
    updateCalc();
    renderTable();

    return {
      onStateChange: renderLiveShop,
      onShow: renderLiveShop
    };
  }
};
