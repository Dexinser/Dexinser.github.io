import type { AtlasModule } from "../types/world";
import { copyToClipboard, el } from "../utils/dom";

const CHECKLIST_KEY = "v2ex_world_atlas_boss_checklist_v1";

interface CheckItem {
  id: string;
  label: string;
  detail: string;
}

const BOSS_CHECKLIST: CheckItem[] = [
  { id: "lantern", label: "先打造一盏「铁质提灯」", detail: "在苍火墓窟下方第四座工作台「大工工作台」或其它工作台打造，永不熄灭，彻底解决深处漆黑问题。" },
  { id: "repair", label: "修缮主武器 & 挑顺手招式", detail: "0.126.15 支持多种武器及修缮保养；进门前务必检查耐久度，低耐久会明显影响输出。" },
  { id: "spend-courage", label: "进雾门前必须先回火堆转化「胆魄 / 精魄」", detail: "核心铁律！在吊篮火或集结火旁歇息即可把打小怪赢得的胆魄转化为成长；战死会把随身未转化的胆魄全丢。" },
  { id: "coffee", label: "喝一杯烘焙熟咖啡（+25% 移速）", detail: "持续 1 小时、可叠 3 小时，拉开与三头狼的扑击距离和绕后容错率提升非常明显。" },
  { id: "controls", label: "熟悉「目标锁定 + 格挡 + 闪避」（可选手柄）", detail: "新版本已完整支持 Xbox 与 PlayStation 手柄，动作战闪避与锁定手感远好于纯键鼠。" },
  { id: "party", label: "组队分工（1 人拉仇恨 / 其余绕侧背输出）", detail: "切忌三人挤在正面同时吃 AOEs。轮流格挡吸引 Boss 面向，队友绕后安全偷刀；状态见底拉开等 Boss 转目标。" }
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
  description: "WORLD 0.126.15 苍火墓窟、胆魄升级机制、三头狼开荒攻略与新工艺速查",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    // Top explanation banner
    root.appendChild(
      el("div", { className: "banner catacomb-card" },
        el("div", { className: "banner-title", textContent: "WORLD 0.126.15 更新重点：为什么你死一次「精魄」全丢了？" }),
        el("div", { className: "small muted" },
          "新版引入了类似「魂系」的实时近战与历练系统：打小怪获得的是「胆魄」（你看到的精魄），它只是未结算的临时点数。必须在「吊篮火」或「集结火」旁歇息才能永久转化为角色成长！雾门后提示「必须决出胜负才能出来」，一旦战死，随身未转化的胆魄就会丢失。"
        )
      )
    );

    // Two confirmed underground combat entrances
    const entrancesGrid = el("div", { className: "cards-grid" });
    entrancesGrid.appendChild(
      el("div", { className: "card catacomb-card", style: "display:grid;gap:8px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "🔥 苍火墓窟（aldanore-t5）" }),
          el("span", { className: "badge badge-catacomb", textContent: "官方 CDN 已确认" })
        ),
        el("div", { className: "small muted mono", textContent: "坐标 (-415, 620) · 海拔 32.4m · 主岛山脚下" }),
        el("p", { className: "small", style: "margin:0;", textContent: "0.126.15 新增的独立地下石窟（CDN 中标记 kind: \"catacomb\"）。借助地下小地图深入幽暗回廊，雾门之后即为强敌 Boss 战；墓窟入口下方就是第四座工作台「大工工作台」。" }),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm primary",
            textContent: "复制坐标 (-415, 620)",
            onclick: async () => {
              const ok = await copyToClipboard("-415, 620");
              ctx.showToast(ok ? "已复制苍火墓窟坐标：-415, 620" : "-415, 620", ok ? "ok" : "warn");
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
      el("div", { className: "card", style: "display:grid;gap:8px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "🚪 锯木厂上方矿道尽头木门" }),
          el("span", { className: "badge badge-imminent", textContent: "需铁质提灯" })
        ),
        el("div", { className: "small muted", textContent: "主岛锯木厂上方矿道深处 · 可开启木门" }),
        el("p", { className: "small", style: "margin:0;", textContent: "官方更新日志明确说明：锯木厂上方矿道尽头新增了一扇可打开的木门，门后是漆黑的地下深处，务必先做出永不熄灭的「铁质提灯」再进入探秘。" }),
        el("div", { className: "small", style: "padding:8px;border-radius:var(--radius-sm);background:var(--surface-2);" },
          el("strong", { textContent: "Q：是不是每个矿洞都有大怪？" }),
          el("div", { className: "muted", textContent: "不是。核对最新 CDN 全部 15 条矿道 JSON 后，目前只有主岛的苍火墓窟（aldanore-t5，kind: \"catacomb\"）与上述锯木厂上方矿道木门开放了地下战斗；外岛其余普通采矿洞暂未配置墓窟/Boss 标识。" })
        )
      )
    );
    root.appendChild(entrancesGrid);

    // Leveling & Boss fight loop
    root.appendChild(
      el("div", { className: "card", style: "display:grid;gap:8px;" },
        el("h2", { className: "card-title", textContent: "正确升级与攻克三头狼（Boss）循环" }),
        el("div", { className: "telemetry-strip" },
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "第 1 步 · 攒装备" }),
            el("strong", { className: "small", textContent: "造提灯 + 武器 + 修缮" }),
            el("div", { className: "metric-sub", textContent: "墓窟下方大工工作台" })
          ),
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "第 2 步 · 刷小怪" }),
            el("strong", { className: "small", textContent: "先不进雾门！" }),
            el("div", { className: "metric-sub", textContent: "在回廊稳打外围小怪攒胆魄" })
          ),
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "第 3 步 · 坐火升级" }),
            el("strong", { className: "small", textContent: "吊篮火 / 集结火歇息" }),
            el("div", { className: "metric-sub", textContent: "胆魄转为永久成长（死也不丢）" })
          ),
          el("div", { className: "metric-card" },
            el("div", { className: "metric-label", textContent: "第 4 步 · 空包进雾" }),
            el("strong", { className: "small", textContent: "零胆魄挑战三头狼" }),
            el("div", { className: "metric-sub", textContent: "就算灭团也零损失，熟悉招式后再斩杀" })
          )
        )
      )
    );

    // Interactive persistent checklist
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

    // 0.126.15 New Crafting & Cultural Features
    const features = [
      { title: "大工工作台", tag: "新工作台", desc: "位于苍火墓窟下方（主岛第 4 座工作台），支持织造帆布与打造新装备。" },
      { title: "铁质提灯", tag: "探索刚需", desc: "永不熄灭，彻底解决 19 世纪黑夜与矿洞深处伸手不见五指的痛点。" },
      { title: "4 种图片招牌", tag: "地块装扮", desc: "贴画阁、铁索屏、夜透苏灯、竖幅矿井井架；支持好友帮投资源共建与挂自定义图片。" },
      { title: "Thole 尖顶帐篷", tag: "社交语音", desc: "搭在自家地块上，最多容纳 7 人围坐并开启帐内专属语音畅聊。" },
      { title: "木质 / 铁质路标", tag: "地块装扮", desc: "亲手立在自家地块上，给过路旅人留言或标出商店/收购信息。" },
      { title: "响堂剧院 & 勋章柜", tag: "文化收藏", desc: "城中高处剧场可预约舞台演出收打赏；抽屉式勋章柜收藏全岛「首次成就」。" },
      { title: "Xbox / PS 手柄", tag: "操控升级", desc: "完整原生支持手柄游玩，近战格挡闪避与视角控制体验大幅提升。" },
      { title: "动态矿脉机制", tag: "挖矿调整", desc: "不再准点固定复原；部分老矿脉枯竭但保留外观，并动态产生新矿脉，脚本秒蹲优势大幅削弱。" }
    ];
    const featGrid = el("div", { className: "cards-grid" });
    for (const f of features) {
      featGrid.appendChild(
        el("div", { className: "card", style: "display:grid;gap:4px;" },
          el("div", { className: "card-header", style: "margin-bottom:0;" },
            el("strong", { textContent: f.title }),
            el("span", { className: "badge badge-unknown", textContent: f.tag })
          ),
          el("div", { className: "small muted", textContent: f.desc })
        )
      );
    }
    root.appendChild(
      el("div", { style: "display:grid;gap:8px;" },
        el("h2", { className: "card-title", style: "padding-inline:2px;", textContent: "0.126.15 其余重大更新速查" }),
        featGrid
      )
    );
  }
};
