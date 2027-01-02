import type { AtlasModule } from "../types/world";
import { copyToClipboard, el, fmtClock, fmtRemaining } from "../utils/dom";

const CHECKLIST_KEY = "v2ex_world_atlas_boss_checklist_v1";
const CHEST_TIMERS_KEY = "v2ex_world_atlas_catacomb_chests_v2";
const CHEST_RESPAWN_MS = 8 * 3600 * 1000;

interface ChestTimers {
  chest1: number | null;
  chest2: number | null;
}

interface ChestSpec {
  key: keyof ChestTimers;
  name: string;
  coord: string;
  location: string;
}

const CHEST_SPECS: ChestSpec[] = [
  { key: "chest1", name: "宝箱①", coord: "-448, 541", location: "苍火墓窟迷宫层西边" },
  { key: "chest2", name: "宝箱②", coord: "-436, 520", location: "苍火墓窟迷宫层西边" }
];

function loadChestTimers(): ChestTimers {
  try {
    const raw = localStorage.getItem(CHEST_TIMERS_KEY);
    if (!raw) return { chest1: null, chest2: null };
    const parsed = JSON.parse(raw) as Partial<ChestTimers>;
    return {
      chest1: typeof parsed.chest1 === "number" && Number.isFinite(parsed.chest1) ? parsed.chest1 : null,
      chest2: typeof parsed.chest2 === "number" && Number.isFinite(parsed.chest2) ? parsed.chest2 : null
    };
  } catch {
    return { chest1: null, chest2: null };
  }
}

function saveChestTimers(timers: ChestTimers): void {
  try {
    localStorage.setItem(CHEST_TIMERS_KEY, JSON.stringify(timers));
  } catch {
    // Ignore storage errors
  }
}

interface CheckItem {
  id: string;
  label: string;
  detail: string;
}

const BOSS_CHECKLIST: CheckItem[] = [
  { id: "lantern", label: "先打造一盏「铁质提灯」", detail: "铁锭 3 + 麻 1，任意工作台免费制作，永不熄灭，地下探路与摸箱刚需。" },
  { id: "bandages", label: "备足至少 10 卷麻布绷带", detail: "1 捆麻可制 2 卷绷带；绷带补血需 4 秒，双人打「三更」时轮流拉仇恨与补血。" },
  { id: "repair", label: "修缮主武器 & 挑顺手招式", detail: "战斗命中会消耗工具/武器耐久度；进雾门前务必检查耐久，低耐久影响输出。" },
  { id: "spend-courage", label: "进雾门前先回火堆转化「胆魄」", detail: "在吊篮火或集结火旁歇息即可把胆魄转为永久成长；战死不掉背包与铜币，随身胆魄留在倒下处可回去捡回。" },
  { id: "coffee", label: "喝一杯烘焙熟咖啡（+25% 移速）", detail: "持续 1 小时、可叠 3 小时，拉开与「贯胸」或三头狼「三更」的扑击距离与绕后容错明显提升。" },
  { id: "party", label: "2 人配合分工（1 人拉仇恨攻击 / 另 1 人补血）", detail: "V2EX 首杀实测（t/1268495）：1 人稳定拉仇恨与输出，另 1 人趁隙用 4 秒绷带回血，轮换压低血线。" }
];

interface WorkbenchRecipe {
  index: number;
  name: string;
  materials: string;
  note: string;
  tag?: string;
}

const WORKBENCH_RECIPES: WorkbenchRecipe[] = [
  { index: 1, name: "伐木斧", materials: "木料 1 + 铁锭 2", note: "制作耗时 15s（1 级面板：物攻 130 · 力 B / 灵 D · 耐久 150）" },
  { index: 2, name: "鹤嘴镐", materials: "木料 1 + 铁锭 3", note: "制作耗时 28s，占 2×3 格（1 级面板：物攻 125 · 力 C / 灵 C · 耐久 200）" },
  { index: 3, name: "帆布", materials: "麻 2", note: "造船、帐篷与四大招牌营造包核心材料；0.132.11 起可采城中野生麻" },
  { index: 4, name: "提灯", materials: "铁锭 3 + 麻 1", note: "永不熄灭，墓窟迷宫、岩洞与黑夜航行刚需" },
  { index: 5, name: "大梁", materials: "原木 2", note: "地块营造（如井架招牌）与建筑结构件，0.132.11 起艾达可收" },
  { index: 6, name: "铁板", materials: "铁锭 4", note: "制作耗时 18s，占 2×2 格；0.132.11 起海滨商行艾达已收（每日浮动）" },
  { index: 7, name: "铁链", materials: "铁锭 4", note: "营造与装饰金属配件，0.132.11 起艾达可收（每日浮动）" },
  { index: 8, name: "篝火包", materials: "原木 2", note: "新手前 15 分钟冷启动卖艾达过渡，或野外照明取暖" },
  { index: 9, name: "木牌", materials: "原木 2", note: "立于自家地块展示告示/店铺信息，0.132.11 起艾达可收" },
  { index: 10, name: "铁牌", materials: "铁锭 4", note: "耐用金属路牌立于自家地块，0.132.11 起艾达可收" },
  { index: 11, name: "帐篷（Thole 7人）", materials: "帆布 8 + 木料 4 + 铁锭 2 + 提灯 1 + 麻绳 1", note: "搭在自家地块，最多 7 人围坐并开启帐内专属语音" },
  { index: 12, name: "贴画阁营造包", materials: "木料 2 + 麻绳 1 + 帆布 1", note: "地块图片招牌营造包，立桩后可与好友共同投料落成" },
  { index: 13, name: "铁索屏营造包", materials: "木料 2 + 麻绳 1 + 帆布 1", note: "地块图片招牌营造包，支持挂自定义图片" },
  { index: 14, name: "苏灯营造包", materials: "木料 2 + 麻绳 1 + 帆布 1", note: "夜透苏灯图片招牌营造包，夜间发光展示" },
  { index: 15, name: "井架营造包", materials: "木料 2 + 麻绳 1 + 帆布 1", note: "制作耗时 50s，占 3×2 格；竖幅矿井井架招牌，落成投料见表下附注" },
  { index: 16, name: "割胶工具", materials: "木料 1 + 铁锭 2 + 麻 1", note: "永不磨损；前往 Ehtelë 清泉岛泻湖南岸橡胶林割取生胶", tag: "0.132 新增" },
  { index: 17, name: "留言簿", materials: "配方待实测（任意工作台制作）", note: "立于自家地块（每块地 1 座），供访客手写签名留言与留神秘包裹", tag: "0.132 新增" }
];

function loadChecks(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveChecks(map: Record<string, boolean>): void {
  try {
    localStorage.setItem(CHECKLIST_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export const catacombGuideModule: AtlasModule = {
  id: "catacomb-guide",
  title: "墓窟与Boss",
  description: "WORLD 0.134.6 苍火墓窟、双 Boss 勘误、双宝箱 8h 倒计时、17 张工作台图纸与版本速查",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    // Top explanation & death-mechanic correction banner
    root.appendChild(
      el("div", { className: "banner catacomb-card" },
        el("div", { className: "banner-title", textContent: "地下图与死亡机制勘误：两处独立地下图 · 战死不掉包、胆魄可捡回" }),
        el("div", { className: "small muted" },
          "「苍火墓窟」与「T4 锯木厂上方矿道尽头木门」是两处独立地下图，分别镇守不同 Boss（「贯胸」与三头狼「三更」）。战死不会掉落背包物品、工具和铜币；随身未转化的胆魄会留在倒下处（玩家实测可回去捡回）。在「吊篮火」或「集结火」旁歇息可将胆魄永久转化为角色属性成长。"
        )
      )
    );

    // Two distinct underground dungeons & dual bosses
    const entrancesGrid = el("div", { className: "cards-grid" });
    entrancesGrid.appendChild(
      el("div", { className: "card catacomb-card", style: "display:grid;gap:8px;align-content:start;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "🔥 苍火墓窟（The Palefire Catacomb）" }),
          el("span", { className: "badge badge-catacomb", textContent: "Boss：贯胸" })
        ),
        el("div", { className: "small muted mono", textContent: "入口 (-415, 626) · 雾门 (-428, 511) · 三层迷宫" }),
        el("p", {
          className: "small",
          style: "margin:0;",
          textContent: "路线：前厅 → 西走廊下楼 → 大火盆根厅 → 东骨龛长廊下楼 → 迷宫层。地下按 C 查实时坐标（M 键地面地图在地下无效）。迷宫层西边藏有每 8 小时刷新的双宝箱；雾门 (-428, 511) 内 Boss 为「贯胸」，战死在墓窟门口吊篮火边醒来。"
        }),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm primary",
            textContent: "复制入口 (-415, 626)",
            onclick: async () => {
              const ok = await copyToClipboard("-415, 626");
              ctx.showToast(ok ? "已复制苍火墓窟入口坐标：-415, 626" : "-415, 626", ok ? "ok" : "warn");
            }
          }),
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "复制雾门 (-428, 511)",
            onclick: async () => {
              const ok = await copyToClipboard("-428, 511");
              ctx.showToast(ok ? "已复制「贯胸」雾门坐标：-428, 511" : "-428, 511", ok ? "ok" : "warn");
            }
          }),
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "在海图查看",
            onclick: () => ctx.onNavigateModule("ore-tracker")
          })
        )
      )
    );

    entrancesGrid.appendChild(
      el("div", { className: "card", style: "display:grid;gap:8px;align-content:start;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "🐺 T4 锯木厂上方矿道尽头木门" }),
          el("span", { className: "badge badge-danger", textContent: "Boss：三更（三头狼）" })
        ),
        el("div", { className: "small muted", textContent: "独立地下图（与苍火墓窟互不相通）· 双层天然岩洞" }),
        el("p", {
          className: "small",
          style: "margin:0;",
          textContent: "主岛 T4 锯木厂上方矿道深处的可开启木门，门后是双层天然岩洞（务必带永不熄灭的「铁质提灯」）。尽头 Boss 为三头狼「三更」，战死后回到木门外满血复活。"
        }),
        el("div", { className: "small", style: "padding:8px;border-radius:var(--radius-sm);background:var(--surface-2);display:grid;gap:4px;" },
          el("strong", { textContent: "V2EX 玩家首杀实测打法（t/1268495）：" }),
          el("div", { className: "muted", textContent: "2 人配合：1 人拉仇恨 + 攻击，另 1 人抓紧补血（绷带补血需 4 秒，至少带 10 卷绷带）。" }),
          el("div", { className: "muted", textContent: "实测奖励：2000 胆魄 + 小狗挂件（占背包 4 格，战斗中可回血）+ 通关勋章 + 1 个 V2EX 邀请码。" })
        )
      )
    );
    root.appendChild(entrancesGrid);

    // Dual-Chest 8h Countdown Module
    let chestTimers = loadChestTimers();
    const chestCard = el("div", { className: "card", style: "display:grid;gap:10px;" });
    const chestBadgeMap = new Map<keyof ChestTimers, HTMLElement>();
    const chestDetailMap = new Map<keyof ChestTimers, HTMLElement>();

    function updateChestTick(now = Date.now()): void {
      for (const spec of CHEST_SPECS) {
        const badge = chestBadgeMap.get(spec.key);
        const detail = chestDetailMap.get(spec.key);
        if (!badge || !detail) continue;

        const openedAt = chestTimers[spec.key];
        if (openedAt === null) {
          badge.className = "badge badge-ready";
          badge.textContent = "未记录（默认可开）";
          detail.textContent = "开箱后点「记录已开箱」，自动启动 8 小时独立倒计时。";
          continue;
        }

        const readyAt = openedAt + CHEST_RESPAWN_MS;
        const remMs = readyAt - now;
        if (remMs <= 0) {
          badge.className = "badge badge-ready";
          badge.textContent = "✅ 已重新装满可开";
          detail.textContent = `上次开箱 ${fmtClock(openedAt)} · 已满 8 小时（若按 E 提示空箱等几秒再按）`;
        } else {
          badge.className = `badge ${remMs <= 15 * 60 * 1000 ? "badge-imminent" : "badge-cooling"} mono`;
          badge.textContent = `冷却中 · 剩余 ${fmtRemaining(remMs)}`;
          detail.textContent = `上次开箱 ${fmtClock(openedAt)} · 预计 ${fmtClock(readyAt)} 重新装满`;
        }
      }
    }

    const chestGrid = el("div", { className: "cards-grid" });
    for (const spec of CHEST_SPECS) {
      const badge = el("span", { className: "badge badge-unknown mono" });
      const detail = el("div", { className: "small muted mono" });
      chestBadgeMap.set(spec.key, badge);
      chestDetailMap.set(spec.key, detail);

      chestGrid.appendChild(
        el("div", { className: "metric-card", style: "gap:6px;" },
          el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;" },
            el("strong", { className: "small mono", textContent: `${spec.name} (${spec.coord})` }),
            badge
          ),
          el("div", { className: "small muted", textContent: `${spec.location} · 单箱实测 100~183 铜或约 154 胆魄` }),
          detail,
          el("div", { className: "btn-group" },
            el("button", {
              type: "button",
              className: "btn sm primary",
              textContent: "记录已开箱 (8h)",
              onclick: () => {
                chestTimers = { ...chestTimers, [spec.key]: Date.now() };
                saveChestTimers(chestTimers);
                updateChestTick(Date.now());
                ctx.showToast(`已记录 ${spec.name} 开箱时刻，8 小时后提醒可开`, "ok");
              }
            }),
            el("button", {
              type: "button",
              className: "btn sm",
              textContent: "复制坐标",
              onclick: async () => {
                const ok = await copyToClipboard(spec.coord);
                ctx.showToast(ok ? `已复制 ${spec.name} 坐标：${spec.coord}` : spec.coord, ok ? "ok" : "warn");
              }
            })
          )
        )
      );
    }

    chestCard.appendChild(
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("h2", { className: "card-title", textContent: "🧰 苍火墓窟双宝箱 8 小时独立倒计时" }),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "两箱同时记录",
            onclick: () => {
              const t = Date.now();
              chestTimers = { chest1: t, chest2: t };
              saveChestTimers(chestTimers);
              updateChestTick(t);
              ctx.showToast("已同时记录宝箱①与宝箱②的 8 小时倒计时", "ok");
            }
          }),
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "清空",
            onclick: () => {
              chestTimers = { chest1: null, chest2: null };
              saveChestTimers(chestTimers);
              updateChestTick(Date.now());
              ctx.showToast("已清空双宝箱倒计时记录", "info");
            }
          })
        )
      )
    );
    chestCard.appendChild(
      el("div", {
        className: "small muted",
        textContent: "每人独立计算、不用抢、开过后 8 小时重新装满。两箱合计每次稳定出约 200 ~ 350 铜或胆魄（单箱 100 ~ 183 铜或约 154 胆魄）。提示：若刚显示装满时按 E 提示空箱，原地等几秒再按 E 即可正常打开。"
      })
    );
    chestCard.appendChild(chestGrid);
    updateChestTick(Date.now());
    root.appendChild(chestCard);

    // Verified Combat & Reward Reference Card
    root.appendChild(
      el("div", { className: "card", style: "display:grid;gap:10px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "战斗数值、死亡机制与「三更」首杀奖励" }),
          el("span", { className: "badge badge-accent", textContent: "社区实测汇总" })
        ),
        el("div", { className: "telemetry-strip" },
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "三更首杀实测奖励" }),
            el("strong", { className: "small", textContent: "2000 胆魄 + 小狗挂件 + 勋章 + 邀请码" }),
            el("div", { className: "metric-sub", textContent: "小狗挂件占背包 4 格，战斗中可回血；附 1 个 V2EX 邀请码" })
          ),
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "死亡机制勘误" }),
            el("strong", { className: "small", textContent: "不掉背包/工具/铜币 · 胆魄可捡回" }),
            el("div", { className: "metric-sub", textContent: "随身胆魄留在倒下处，玩家实测可回去捡回" })
          ),
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "升级门槛与基础属性" }),
            el("strong", { className: "small", textContent: "1→2 级需 747 胆魄（小怪 ~20/只）" }),
            el("div", { className: "metric-sub", textContent: "1 级基础 400 HP / 100 精力 / 5% 减伤（可加点体/耐/力/灵）" })
          ),
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "补血与武器面板参考" }),
            el("strong", { className: "small", textContent: "绷带回血 4 秒（至少备 10 卷）" }),
            el("div", { className: "metric-sub", textContent: "1 捆麻制 2 卷绷带；打中敌人扣武器耐久，战前记得修缮" })
          )
        ),
        el("div", { className: "small muted" },
          "1 级工具/武器面板参考：鹤嘴镐（物攻 125 · 力 C / 灵 C · 暴击 ×2.2 · 耐久 200）· 伐木斧（物攻 130 · 力 B / 灵 D · 暴击 ×1.8 · 耐久 150）。"
        )
      )
    );

    // Interactive persistent Boss checklist
    const checks = loadChecks();
    const checklistCard = el("div", { className: "card", style: "display:grid;gap:8px;" });
    const progressBadge = el("span", { className: "badge badge-accent mono" });
    const listHost = el("div", { style: "display:grid;gap:6px;" });

    function updateProgress(): void {
      const done = BOSS_CHECKLIST.filter((i) => checks[i.id]).length;
      progressBadge.textContent = `已完成 ${done} / ${BOSS_CHECKLIST.length}`;
      progressBadge.className = `badge ${done === BOSS_CHECKLIST.length ? "badge-ready" : "badge-accent"} mono`;
    }

    for (const item of BOSS_CHECKLIST) {
      const cb = el("input", { type: "checkbox", checked: Boolean(checks[item.id]) });
      cb.addEventListener("change", () => {
        checks[item.id] = cb.checked;
        saveChecks(checks);
        updateProgress();
      });
      listHost.appendChild(
        el("label", { className: "checklist-row" },
          cb,
          el("div", null,
            el("div", { style: "font-weight:600;", textContent: item.label }),
            el("div", { className: "small muted", textContent: item.detail })
          )
        )
      );
    }
    updateProgress();

    checklistCard.appendChild(
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("h2", { className: "card-title", textContent: "Boss 战前准备清单（本地自动保存）" }),
        progressBadge
      )
    );
    checklistCard.appendChild(listHost);
    root.appendChild(checklistCard);

    // 17 Workbench Recipes Quick Reference Table with keyword search
    const recipeCard = el("div", { className: "card", style: "display:grid;gap:10px;" });
    const recipeSearch = el("input", {
      type: "search",
      className: "input",
      placeholder: "搜索 17 张工作台图纸（如 割胶 / 提灯 / 留言簿 / 井架）",
      "aria-label": "搜索工作台图纸"
    });
    const recipeCountEl = el("span", { className: "small muted mono", textContent: `共 ${WORKBENCH_RECIPES.length} 张图纸` });
    const recipeTbody = el("tbody");

    function renderRecipes(): void {
      const q = recipeSearch.value.trim().toLowerCase();
      const filtered = q
        ? WORKBENCH_RECIPES.filter((r) => `${r.index} ${r.name} ${r.materials} ${r.note} ${r.tag ?? ""}`.toLowerCase().includes(q))
        : WORKBENCH_RECIPES;
      recipeCountEl.textContent = `显示 ${filtered.length} / ${WORKBENCH_RECIPES.length} 张图纸`;
      recipeTbody.replaceChildren();
      if (filtered.length === 0) {
        recipeTbody.appendChild(
          el("tr", null, el("td", { colSpan: "4", className: "small muted", textContent: "没有匹配的工作台图纸。" }))
        );
        return;
      }
      for (const r of filtered) {
        recipeTbody.appendChild(
          el("tr", null,
            el("td", { dataset: { label: "#" }, className: "mono small muted", textContent: String(r.index) }),
            el("th", null,
              r.name,
              r.tag ? el("span", { className: "badge badge-ready", style: "margin-inline-start:6px;", textContent: r.tag }) : null
            ),
            el("td", { dataset: { label: "材料配方" }, className: "mono small", style: "font-weight:600;", textContent: r.materials }),
            el("td", { dataset: { label: "说明" }, className: "small muted", textContent: r.note })
          )
        );
      }
    }

    recipeSearch.addEventListener("input", renderRecipes);

    recipeCard.appendChild(
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("h2", { className: "card-title", textContent: "🛠️ 17 张工作台图纸速查表（0.132.11 全量）" }),
        el("div", { className: "btn-group" },
          recipeCountEl,
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "复制大工工作台 (-442, 652)",
            onclick: async () => {
              const ok = await copyToClipboard("-442, 652");
              ctx.showToast(ok ? "已复制大工工作台坐标：-442, 652" : "-442, 652", ok ? "ok" : "warn");
            }
          })
        )
      )
    );
    recipeCard.appendChild(
      el("div", {
        className: "small muted",
        textContent: "普通工作台（木匠工作台、细木工作台、集市工作台、大工工作台）图纸完全一致、免费制作不收钱；大工工作台位于苍火墓窟入口外西南火炬旁 (-442, 652)，海拔约 24m。"
      })
    );
    recipeCard.appendChild(recipeSearch);
    recipeCard.appendChild(
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": "17 张工作台图纸速查表" },
        el("table", null,
          el("thead", null,
            el("tr", null,
              el("th", { textContent: "#" }),
              el("th", { textContent: "图纸名称" }),
              el("th", { textContent: "材料配方" }),
              el("th", { textContent: "耗时 / 格数 / 用途说明" })
            )
          ),
          recipeTbody
        )
      )
    );
    recipeCard.appendChild(
      el("div", {
        className: "small muted",
        style: "padding:8px 10px;border-radius:var(--radius-sm);background:var(--surface-2);",
        textContent: "附注 · 井架招牌落成投料参考（玩家反馈）：大梁 16 + 木料 46 + 铁锭 29 + 铁板 7 + 麻绳 2 + 提灯 4（折合约 55 原木 + 69 铁锭 + 6 麻，井架营造包另算）。"
      })
    );
    renderRecipes();
    root.appendChild(recipeCard);

    // WORLD 0.134.6 Version Highlights Quick Reference
    const features = [
      { title: "武器与工具首次获得展示 & 端详", tag: "0.134.6", desc: "首次入手自动举起展示名称用途；背包/快捷栏选中按 E（手柄 R3）可在火光下自由旋转缩放细看，并对比当前手持属性。" },
      { title: "V2EX 首页直显集市告示板", tag: "0.134.6", desc: "主站/Edge 桌面首页往下翻即可直看告示板（支持 **加粗** / *斜体*、回复小红旗、自然泛黄效果）；官方介绍站：https://world.v2ex.com/zh/" },
      { title: "第三人称骑行 & 停车架亮灯", tag: "0.134.6", desc: "高轮自行车新增 3 处石座铁架停车架、夜间亮灯与大/小地图标出；支持第三人称骑行（键鼠 F+滚轮 / 手柄 R3+上下 / 手机按钮，自动避障并记住偏好）。" },
      { title: "Safari / iOS 定格与浮空修复", tag: "0.134.6", desc: "修复 Safari / iOS / iPadOS 偶发永久定格卡死，以及走出矿洞后停车架浮空问题。" },
      { title: "给木牌点赞 & 帧率优化", tag: "0.133.3", desc: "支持给他人地块木牌点赞；重点优化锯木厂附近与咖啡岛城区帧率。" },
      { title: "地块留言簿与神秘包裹", tag: "0.132.11", desc: "每块地可立 1 座留言簿，访客手写签名留言并附 1 件礼物包裹；新留言/包裹同步触发游戏聊天栏与 V2EX 站内提醒。" },
      { title: "Ehtelë 橡胶林割胶 & 城中野生麻", tag: "0.132.11", desc: "工作台造永不磨损「割胶工具」（木料 1 + 铁锭 2 + 麻 1）赴清泉岛割生胶；主岛草坪随机长 12 株无冷却野生麻。" },
      { title: "海滨商行每日浮动行情", tag: "0.132.11", desc: "橱窗/木架/柜台全量陈列，收购价随游戏日夜每日浮动；新增收购生胶、铁板及提灯/帆布/大梁/铁链/帐篷/木牌/铁牌/留言簿。" }
    ];
    const featGrid = el("div", { className: "cards-grid" });
    for (const f of features) {
      const isLatest = f.tag === "0.134.6" || f.tag === "0.133.3";
      featGrid.appendChild(
        el("div", { className: "card", style: "display:grid;gap:4px;" },
          el("div", { className: "card-header", style: "margin-bottom:0;" },
            el("strong", { textContent: f.title }),
            el("span", { className: isLatest ? "badge badge-ready" : "badge badge-unknown", textContent: f.tag })
          ),
          el("div", { className: "small muted", textContent: f.desc })
        )
      );
    }
    root.appendChild(
      el("div", { style: "display:grid;gap:8px;" },
        el("h2", { className: "card-title", style: "padding-inline:2px;", textContent: "WORLD 0.134.6 版本重大更新速查" }),
        featGrid
      )
    );

    return {
      updateTick: (now) => {
        updateChestTick(now);
      },
      onShow: () => {
        updateChestTick(Date.now());
      }
    };
  }
};
