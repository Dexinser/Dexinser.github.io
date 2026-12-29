export type AdaCategory = "wood" | "ore" | "farm" | "craft";

export interface AdaPriceItem {
  id: string;
  name: string;
  category: AdaCategory;
  categoryLabel: string;
  rawInput: string;
  adaPrice: number | null;
  priceText: string;
  equivalentPerRaw: string;
  multiplier: string;
  statusTag: "recommended" | "avoid" | "dynamic" | "intermediate" | "self-use";
  note: string;
}

export interface MoneyRoute {
  id: string;
  rank: string;
  title: string;
  hourlyRange: string;
  risk: string;
  summary: string;
  steps: string[];
  tips: string[];
  tone: "ok" | "accent" | "warn" | "danger";
}

export interface EconomyRule {
  label: string;
  value: string;
  detail: string;
}

export const ECONOMY_RULES: EconomyRule[] = [
  { label: "货币换算", value: "1 银 = 100 铜 · 1 金 = 100 银", detail: "社区论坛与 WORLD 交易通用参考单位。" },
  { label: "交易税率", value: "森林岛 9% · 太阳岛 6% · 外岛 3%", detail: "玩家当面以物易物 0% 税率；为几杯咖啡专门跨岛避税通常不划算。" },
  { label: "熔炉燃料", value: "32 格满炉耗 2 木炭 = 4 铜", detail: "单块矿石燃料成本仅 0.125 铜；木炭燃烧 2 分钟/块（木板 1 分钟/块）。" },
  { label: "艾达压价", value: "动态库存压价机制", detail: "每多收 1 件同类商品收购价约降 1 铜（咖啡已由 ~36 铜压至 12~13 铜底部）；倾销原木无法顶掉咖啡库存。" }
];

export const ADA_ITEMS: AdaPriceItem[] = [
  {
    id: "log",
    name: "原木",
    category: "wood",
    categoryLabel: "林木/燃料",
    rawInput: "伐木直接获得",
    adaPrice: 1,
    priceText: "1 铜",
    equivalentPerRaw: "1 铜 / 原木",
    multiplier: "1×",
    statusTag: "avoid",
    note: "切勿直接卖原木！至少合篝火包或切木板烧木炭。"
  },
  {
    id: "campfire",
    name: "篝火包",
    category: "wood",
    categoryLabel: "林木/燃料",
    rawInput: "2 原木合成",
    adaPrice: 3,
    priceText: "3 铜",
    equivalentPerRaw: "1.5 铜 / 原木",
    multiplier: "1.5×",
    statusTag: "intermediate",
    note: "零设备冷启动过渡（前 15 分钟），有锯架和炉子后立刻转烧炭。"
  },
  {
    id: "plank",
    name: "木板",
    category: "wood",
    categoryLabel: "林木/燃料",
    rawInput: "1 原木锯架 → 2 木板",
    adaPrice: null,
    priceText: "中间品（建议烧炭）",
    equivalentPerRaw: "燃料 1 分钟/块",
    multiplier: "—",
    statusTag: "intermediate",
    note: "直接烧木板作燃料不划算（木炭耐烧 2 倍），推荐全部进炉烧炭。"
  },
  {
    id: "charcoal",
    name: "木炭",
    category: "wood",
    categoryLabel: "林木/燃料",
    rawInput: "1 原木 → 2 木板 → 2 木炭",
    adaPrice: 2,
    priceText: "2 铜 / 块",
    equivalentPerRaw: "4 铜 / 原木",
    multiplier: "4×",
    statusTag: "recommended",
    note: "燃料 2 分钟/块（木板 2 倍）。当前版本最稳、零抢点风险的搬砖硬通货。"
  },
  {
    id: "iron_ore",
    name: "铁矿石",
    category: "ore",
    categoryLabel: "矿产/金属",
    rawInput: "矿洞镐头采集",
    adaPrice: 1,
    priceText: "1 铜",
    equivalentPerRaw: "1 铜 / 矿",
    multiplier: "1×",
    statusTag: "avoid",
    note: "直接卖原矿血亏！满炉炼锭直接翻 5 倍。"
  },
  {
    id: "iron_ingot",
    name: "铁锭",
    category: "ore",
    categoryLabel: "矿产/金属",
    rawInput: "1 铁矿满炉冶炼（耗 0.125 铜炭）",
    adaPrice: 5,
    priceText: "5 铜",
    equivalentPerRaw: "净利 ≈ 4.88 铜 / 矿",
    multiplier: "5×",
    statusTag: "recommended",
    note: "32 格满炉净赚约 156 铜，是跨岛跑矿的基础利润来源。"
  },
  {
    id: "gold_ore",
    name: "金矿石",
    category: "ore",
    categoryLabel: "矿产/金属",
    rawInput: "每矿道动态最多刷 1 块",
    adaPrice: null,
    priceText: "务必熔炼（勿直卖）",
    equivalentPerRaw: "稀有动态刷新",
    multiplier: "—",
    statusTag: "intermediate",
    note: "无固定点位，路过顺手摸到就是赚到，一定炼成金锭。"
  },
  {
    id: "gold_ingot",
    name: "金锭",
    category: "ore",
    categoryLabel: "矿产/金属",
    rawInput: "1 金矿熔炉冶炼",
    adaPrice: 45,
    priceText: "45 铜",
    equivalentPerRaw: "净利 ≈ 44.88 铜 / 矿",
    multiplier: "高爆发",
    statusTag: "recommended",
    note: "跨岛扫矿核心彩蛋，单趟摸 2 块金矿即可净增 90 铜。"
  },
  {
    id: "coffee_seed",
    name: "咖啡生种子",
    category: "farm",
    categoryLabel: "种植/咖啡",
    rawInput: "太阳岛劳夫买入 8 铜",
    adaPrice: 16,
    priceText: "16 铜",
    equivalentPerRaw: "净赚 +8 铜",
    multiplier: "2×",
    statusTag: "dynamic",
    note: "利润翻倍但补货量极少，路过太阳岛顺手带即可，不宜当主业。"
  },
  {
    id: "roasted_coffee",
    name: "烘焙熟咖啡",
    category: "farm",
    categoryLabel: "种植/咖啡",
    rawInput: "自种烘焙成本 ≈ 8 铜/杯",
    adaPrice: 12,
    priceText: "12 铜（动态压价锁底）",
    equivalentPerRaw: "基准曾 ~36 铜",
    multiplier: "1.5×",
    statusTag: "self-use",
    note: "与太阳岛劳夫同价，已无跨岛倒卖差价。最划算用法是自饮：移速 +25%（1h/杯，可叠 3h）。"
  },
  {
    id: "flax_rope_sail",
    name: "亚麻 / 麻绳 / 帆布",
    category: "craft",
    categoryLabel: "造船/加工",
    rawInput: "海滨商行抢购种子加工",
    adaPrice: null,
    priceText: "约 +2 铜 / 颗种子净利",
    equivalentPerRaw: "补货少 / 刚需",
    multiplier: "低",
    statusTag: "avoid",
    note: "卖艾达极不划算。造船刚需，建议自留造船或与其他玩家 0% 税率以物易物。"
  }
];

export const MONEY_ROUTES: MoneyRoute[] = [
  {
    id: "charcoal",
    rank: "🥇 最稳首选",
    title: "森林岛烧炭闭环",
    hourlyRange: "180 ~ 250 铜/h",
    risk: "零竞争 · 不看风向 · 不怕矿洞脚本",
    summary: "树多不扑空，1 原木切 2 木板再烧成 2 木炭可卖 4 铜（4× 增值）。实测 2~3 人共用 3 台锯架依然稳产。",
    steps: [
      "在森林岛大量砍树（配斧头提速，找仓库老板 Pelendur 扩背包）。",
      "原木上锯架全切成木板（1 原木 → 2 木板）。",
      "用木炭作燃料（每块顶 2 分钟，是木板的 2 倍），尽量满炉烧防白烧。",
      "成批出售给艾达（2 铜/块），或留作炼铁燃料。"
    ],
    tips: [
      "理论上 3 块炭可顶 4 炉木板，受限于交互与背包尽量凑满再开炉。",
      "喝自种烘焙咖啡（约 8 铜/h 成本）提速 +25%，跑锯架往返效率明显提升。"
    ],
    tone: "ok"
  },
  {
    id: "triangle-mine",
    rank: "🥈 上限最高",
    title: "大船跨岛三角挖矿炼铁",
    hourlyRange: "峰值 500 ~ 1,000 铜/h（平峰 120 ~ 290）",
    risk: "受抢矿 / 海风顺逆 / 空洞影响大",
    summary: "「森林岛 → 冰霜岛 Helkanórë (37 脉) → 火石岛 Nárondo (32 脉) → 森林岛」，铁矿满炉变铁锭 5× 溢价，出金矿直接爆发。",
    steps: [
      "准备大船 Vesper（120 舱）+ 72 格背包，进洞前喝烘焙咖啡。",
      "先用本工具「矿脉监测」看冷却状态，避开主岛 T4 与脚本高峰。",
      "满载回森林岛分 6 炉满炉冶炼（32 格满炉仅需 2 木炭 = 4 铜燃料）。",
      "全部炼成铁锭（5 铜）与金锭（45 铜）再出售。"
    ],
    tips: [
      "冰岛 + 火岛共 69 条铁矿脉，满载一趟配合 1~2 块金矿可冲 10 银（1,000 铜）。",
      "平峰或被抢空时收益会掉回 120~290 铜/h，务必错峰扫洞。"
    ],
    tone: "accent"
  },
  {
    id: "starter",
    rank: "🥉 新手冷启动",
    title: "前 30 分钟快速起手",
    hourlyRange: "过渡期（目标置办工具与扩包）",
    risk: "极低",
    summary: "不要直卖原木也不要死磕主城 T4。迅速做出篝火包换启动资金，尽快升级到锯木烧炭。",
    steps: [
      "砍树攒原木 → 两根合一个篝火包卖 3 铜（比直卖多 50%）。",
      "优先置办斧头 / 采矿工具，再去仓库找 Pelendur 扩容背包。",
      "有工具后立刻转森林岛烧炭，或去主岛西南冷清 T3（7 脉）炼铁锭。"
    ],
    tips: [
      "避坑清单：直卖原木、直卖铁矿、跨岛倒卖熟咖啡、卖麻绳帆布给艾达。"
    ],
    tone: "warn"
  },
  {
    id: "catacomb-chest",
    rank: "🧭 0.126 新探索",
    title: "苍火墓窟摸宝箱 & 刷胆魄",
    hourlyRange: "收益随宝箱刷新波动（建议顺路摸）",
    risk: "中高（需提灯与战备；战死仅掉未转化胆魄）",
    summary: "0.126.15 开放苍火墓窟与 T4 尽头木门地下区域。带铁质提灯深入回廊岔路开箱，同时刷外围小怪攒胆魄（约 20/只，升级用）。",
    steps: [
      "出发前打造永不熄灭的「铁质提灯」，修缮武器并准备麻布绷带（1 捆麻 → 2 卷）。",
      "喝烘焙咖啡（+25% 移速），从苍火墓窟 (-415, 620) 或 T4 矿道尽头木门进入地下回廊。",
      "优先探索岔路与暗室搜刮宝箱；打外围小怪攒够胆魄就先回吊篮火/集结火歇息转化为成长。",
      "进雾门挑战三头狼 Boss 前务必清空随身胆魄（战死不掉背包物品与铜币，但会清空未转化胆魄）。"
    ],
    tips: [
      "目前官方日志与 /world/state 均未公开宝箱刷新时间与 Boss 精确掉落表；可在「墓窟与Boss」页点击「记录开箱时刻」自行测出刷新间隔。",
      "胆魄无法直接换铜币（1→2 级需 747 胆魄，用于提升生命力/耐力/力气/灵巧）。"
    ],
    tone: "danger"
  }
];
