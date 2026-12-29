import type { AtlasModule } from "../types/world";
import { stateStore } from "../services/stateStore";
import { el } from "../utils/dom";

const PLANNED_MODULES = [
  {
    id: "ferry",
    title: "渡船航线时刻表（已上线）",
    endpoint: "/world/ferry.json & /world/ferry",
    desc: "已接入「航海与气象」标签页，实时显示 6 条渡船航线发船倒计时与主岛出发票价。"
  },
  {
    id: "airship",
    title: "飞艇航班与气象停飞（已上线）",
    endpoint: "/world/airship.json & /world/airship",
    desc: "已接入「航海与气象」标签页，实时监控双向起降场班次与恶劣天气 grounded 停飞状态。"
  },
  {
    id: "shop",
    title: "海滨商行库存与补货（已上线）",
    endpoint: "/world/shop",
    desc: "已接入「赚钱攻略」标签页，实时展示种子价格与 56 格货架售空统计。"
  },
  {
    id: "catacomb-land",
    title: "墓窟 Boss & 七岛买地（已上线）",
    endpoint: "lots/{1..7}.json & tunnels/aldanore-t5.json",
    desc: "已上线「墓窟与Boss」与「买地选址」标签页，覆盖 0.126.15 苍火墓窟、胆魄升级指南及 682 块真实地块检索。"
  },
  {
    id: "notices",
    title: "世界告示板交易信息（预留）",
    endpoint: "/world/notices",
    desc: "可聚合玩家 0% 税率当面求购/出售留言，避免依赖外部聊天群。"
  },
  {
    id: "profit",
    title: "工坊订单 / 勋章进度（预留）",
    endpoint: "/world/works",
    desc: "接入大工工作台、造船与招牌营造包材料清单计算器。"
  }
];

export const extensionsModule: AtlasModule = {
  id: "extensions",
  title: "扩展中心",
  description: "预留模块插槽、已检测状态字段与二次开发接入指南",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    const detectedCard = el("div", { className: "card" });
    const detectedBody = el("div", { className: "small muted" });
    detectedCard.appendChild(
      el("div", { className: "card-header" },
        el("h2", { className: "card-title", textContent: "最近一次 /world/state 检测到的扩展字段" }),
        el("button", { type: "button", className: "btn sm", textContent: "导入状态检测", onclick: () => ctx.onOpenSyncDialog() })
      )
    );
    detectedCard.appendChild(detectedBody);
    root.appendChild(detectedCard);

    const grid = el("div", { className: "cards-grid" });
    for (const m of PLANNED_MODULES) {
      grid.appendChild(
        el("div", { className: "card", style: "display:grid;gap:6px;" },
          el("div", { className: "card-header", style: "margin-bottom:0;" },
            el("h2", { className: "card-title", textContent: m.title }),
            el("span", { className: "badge badge-accent", textContent: "预留插槽" })
          ),
          el("div", { className: "small muted mono", textContent: m.endpoint }),
          el("p", { className: "small", style: "margin:0;", textContent: m.desc })
        )
      );
    }
    root.appendChild(grid);

    root.appendChild(
      el("div", { className: "card" },
        el("h2", { className: "card-title", textContent: "如何新增一个功能模块？" }),
        el("p", { className: "small muted", style: "margin:6px 0;" },
          "本项目采用模块注册表架构，新增功能（例如渡船时刻表、收益计算器）只需 2 步，不会改动已有矿脉监测代码："
        ),
        el("pre", {
          className: "code-block",
          textContent: `// 1. 新建 src/modules/ferry.ts 并导出 AtlasModule\nexport const ferryModule: AtlasModule = {\n  id: "ferry",\n  title: "渡船时刻",\n  description: "靠港与票价监控",\n  mount(ctx) { /* 渲染 DOM，可返回 updateTick/onStateChange/destroy */ }\n};\n\n// 2. 在 src/modules/registry.ts 的 modules 数组加入 ferryModule 即可自动生成分页！`
        })
      )
    );

    function renderDetected(): void {
      detectedBody.replaceChildren();
      const extras = stateStore.getMeta().extraSections;
      if (!extras || extras.length === 0) {
        detectedBody.textContent = "尚未检测到除矿脉外的其他字段。同步一次官方 /world/state JSON 后，这里会自动列出 trees / drops / fires / boats 等可拓展数据源。";
        return;
      }
      const row = el("div", { className: "btn-group" });
      for (const s of extras) {
        row.appendChild(
          el("span", {
            className: "badge badge-ready mono",
            textContent: `${s.key} (${s.type}: ${s.count})`
          })
        );
      }
      detectedBody.appendChild(row);
    }

    renderDetected();
    return {
      onStateChange: renderDetected,
      onShow: renderDetected
    };
  }
};
