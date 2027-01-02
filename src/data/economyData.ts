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
  { label: "每日浮动行情（0.132.11）", value: "全量陈列 · 随游戏日夜每日浮动", detail: "自 0.132.11 起海滨商行橱窗/木架/柜台全量陈列，收购价随游戏日夜每日浮动并受库存影响，交易时以现场价目为准。" },
  { label: "城中 12 株野生麻（0.132.11）", value: "Aldanórë 草坪免费采 · 无冷却", detail: "主岛街道、广场与地块外草坪随机长出 12 株野生麻（地图不标记），成熟按 E 得麻 + 麻籽，摘后别处重生。" },
  { label: "0.134.6 停车架自行车载货提速", value: "仓库旁 / 锯木厂前 / 渡轮码头", detail: "3 处石座铁架停车架随租随走，自带 1~2 行储物格，适合跑锯木、烧炭与城内短途运货。" },
  { label: "V2EX 首页集市告示板 0% 税撮合", value: "支持 **加粗** / *斜体* 发布", detail: "主站/Edge 桌面首页往下翻直看告示板，可直接发收售铁锭、生胶或换物需求，避开商店交易税率。" },
  { label: "艾达 640 格储藏室满格腾格技巧", value: "1 木料(2铜)腾3格 · 1 原木(6铜)腾8格", detail: "艾达储藏室满格时，买 1 木料 2 铜可腾 3 格、买 1 原木 6 铜可腾 8 格，具体按当日浮动行情现场核算。" }
];

export const ADA_ITEMS: AdaPriceItem[] = [
  {
    id: "log",
    name: "原木",
    category: "wood",
    categoryLabel: "林木/燃料",
    rawInput: "伐木直接获得",
    adaPrice: 1,
    priceText: "1 铜（每日浮动）",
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
    priceText: "3 铜（每日浮动）",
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
    priceText: "2 铜 / 块（参考基准）",
    equivalentPerRaw: "4 铜 / 原木",
    multiplier: "4×",
    statusTag: "recommended",
    note: "燃料 2 分钟/块（木板 2 倍）。零抢点风险的搬砖硬通货，0.132.11 起随日夜小幅浮动，以现场为准。"
  },
  {
    id: "iron_ore",
    name: "铁矿石",
    category: "ore",
    categoryLabel: "矿产/金属",
    rawInput: "矿洞镐头采集",
    adaPrice: 1,
    priceText: "1 铜（每日浮动）",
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
    priceText: "5 铜（参考基准）",
    equivalentPerRaw: "净利 ≈ 4.88 铜 / 矿",
    multiplier: "5×",
    statusTag: "recommended",
    note: "32 格满炉净赚约 156 铜，是跨岛跑矿的基础利润来源（0.132.11 起每日浮动，以现场为准）。"
  },
  {
    id: "iron_plate",
    name: "铁板",
    category: "ore",
    categoryLabel: "矿产/金属",
    rawInput: "工作台：4 铁锭 → 1 铁板（18s，占 2×2）",
    adaPrice: null,
    priceText: "每日浮动行情",
    equivalentPerRaw: "0.132.11 起艾达已收",
    multiplier: "浮动",
    statusTag: "dynamic",
    note: "0.132.11 起海滨商行艾达已正式收购铁板，每日价格浮动；出售前对比 4 铁锭当日报价决定是否加工再卖。"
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
    priceText: "45 铜（参考基准）",
    equivalentPerRaw: "净利 ≈ 44.88 铜 / 矿",
    multiplier: "高爆发",
    statusTag: "recommended",
    note: "跨岛扫矿核心彩蛋，单趟摸 2 块金矿即可净增约 90 铜（0.132.11 起每日浮动）。"
  },
  {
    id: "rubber",
    name: "生胶",
    category: "farm",
    categoryLabel: "种植/采集",
    rawInput: "Ehtelë 清泉岛橡胶林割胶（约 1 分钟/块）",
    adaPrice: null,
    priceText: "每日浮动行情",
    equivalentPerRaw: "割胶工具永不磨损",
    multiplier: "新产线",
    statusTag: "recommended",
    note: "0.132.11 新增特产！带割胶工具去清泉岛泻湖南岸橡胶林采割（单树割后休息 1 小时），带回主岛卖给艾达，以现场浮动行情为准。"
  },
  {
    id: "coffee_seed",
    name: "咖啡生种子",
    category: "farm",
    categoryLabel: "种植/采集",
    rawInput: "太阳岛劳夫买入 8 铜",
    adaPrice: 16,
    priceText: "16 铜（参考基准）",
    equivalentPerRaw: "净赚 +8 铜",
    multiplier: "2×",
    statusTag: "dynamic",
    note: "利润翻倍但补货量极少，路过太阳岛顺手带即可，不宜当主业。"
  },
  {
    id: "roasted_coffee",
    name: "烘焙熟咖啡",
    category: "farm",
    categoryLabel: "种植/采集",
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
    rawInput: "城中 12 株野生麻免费采 / 商行购籽加工",
    adaPrice: null,
    priceText: "约 +2 铜 / 颗种子净利（每日浮动）",
    equivalentPerRaw: "0.132.11 城中可零成本采麻",
    multiplier: "刚需",
    statusTag: "avoid",
    note: "卖艾达利润有限。0.132.11 起城中草坪可免费采野生麻，建议优先自留造船、提灯、绷带、割胶工具或 0% 税率玩家互换。"
  },
  {
    id: "craft_goods_0132",
    name: "0.132 新增可交易工艺品",
    category: "craft",
    categoryLabel: "造船/加工",
    rawInput: "提灯 / 帆布 / 大梁 / 铁链 / 帐篷 / 木牌 / 铁牌 / 留言簿",
    adaPrice: null,
    priceText: "每日浮动行情",
    equivalentPerRaw: "全量陈列于海滨商行",
    multiplier: "浮动",
    statusTag: "dynamic",
    note: "0.132.11 起海滨商行橱窗、木架、柜台全量陈列并支持交易上述工艺品，收购价随游戏日夜每日浮动，高价日可择机出货。"
  }
];

export const MONEY_ROUTES: MoneyRoute[] = [
  {
    id: "craft-arbitrage",
    rank: "🔥 0.132 进阶套利",
    title: "艾达每日行情加工套利（提灯 / 铁件 / 帐篷）",
    hourlyRange: "看每日行情 · 高于保本线即放大原料利润",
    risk: "低风险 · 需每日核对海滨商行收购价",
    summary: "自 0.132.11 起艾达按每日浮动价收购提灯、铁板、铁链、铁牌、帐篷等工艺品。下表直接对比「直卖铁锭/麻」与「加工卖成品」净利差。",
    steps: [
      "提灯（3 铁锭 + 1 麻）：付费麻保本线为 21 铜；用城中 12 株野生麻白捡时保本线仅 15 铜，高于该价即比直卖铁锭更赚。",
      "铁板 / 铁链 / 铁牌（纯 4 铁锭，不耗麻）：保本线为 20 铜，缺麻时批量做纯铁件即可直接放大铁锭单价。",
      "Thole 帐篷（5 铁锭 + 18 麻 + 2 原木）：付费麻保本线 135 铜（野生麻仅 27 铜），单件爆发门槛最高。",
      "日常组合：配合 Ehtelë 橡胶林割胶（零耗材）与苍火墓窟双宝箱（每 8h 白捡 200~350 铜），综合收益最高。"
    ],
    tips: [
      "下方「工艺品套利对比器」自动读取 /world/wares 实时收购价，也支持手动填入艾达今日实价并一键切换野生麻 0 成本模式。"
    ],
    tone: "accent"
  },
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
      "成批出售给艾达（基准 2 铜/块，0.132.11 起随日夜浮动），或留作炼铁燃料。"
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
      "全部炼成铁锭（基准 5 铜）与金锭（基准 45 铜）再择高价日出售。"
    ],
    tips: [
      "冰岛 + 火岛共 69 条铁矿脉，满载一趟配合 1~2 块金矿可冲 10 银（1,000 铜）。",
      "0.132.11 起艾达也收铁板（4 铁锭做 1 块），交易前可对比当日铁锭与铁板浮动价。"
    ],
    tone: "accent"
  },
  {
    id: "rubber-tapping",
    rank: "🌿 0.132.11 新产线",
    title: "Ehtelë（清泉岛）橡胶林割胶卖生胶",
    hourlyRange: "约 1 分钟/块生胶 · 每日浮动行情",
    risk: "低风险 · 需跨岛航行 · 单树割后休眠 1h",
    summary: "0.132.11 新增无磨损特产采集线：制作一把永不磨损的「割胶工具」，前往清泉岛泻湖南岸橡胶林批量割胶，带回主岛卖给艾达。",
    steps: [
      "在任意工作台制作「割胶工具」（材料：木料 1 + 铁锭 2 + 麻 1，永不磨损）。",
      "乘船或渡船前往 Ehtelë（清泉岛），直奔泻湖南岸橡胶林（注意：橡胶树不可用斧头砍伐）。",
      "对橡胶树使用割胶工具，约 1 分钟产出 1 块「生胶」（等待期间可自由走动去割下一棵）。",
      "该棵树随后休息 1 小时待割口愈合；满载后带回主岛海滨商行卖给艾达（以当日浮动行情为准）。"
    ],
    tips: [
      "配合主岛城中 12 株野生麻，割胶工具几乎零现金成本即可成型。",
      "可多棵树轮流挂割胶并来回拾取，顺便趁艾达生胶行情偏高日集中出货。"
    ],
    tone: "ok"
  },
  {
    id: "catacomb-chest",
    rank: "🧰 每 8h 稳定白捡",
    title: "苍火墓窟双宝箱每 8 小时稳定白捡",
    hourlyRange: "两箱合计约 200 ~ 350 铜或胆魄 / 8h",
    risk: "低（熟路后几分钟往返，每人独立不抢）",
    summary: "苍火墓窟迷宫层西边藏有两只独立计时宝箱，每人独立计算、不用抢、开过后 8 小时自动重新装满。",
    steps: [
      "携带永不熄灭的「铁质提灯」从主岛苍火墓窟 (-415, 626) 进入，经前厅 → 西走廊下楼 → 大火盆根厅 → 东骨龛长廊下楼到达迷宫层。",
      "地下按 C 查实时坐标（M 键地面地图地下无效），依次前往迷宫层西边：宝箱① (-448, 541) 与宝箱② (-436, 520)。",
      "社区实测单箱稳定产出 100 ~ 183 铜，或约 154 胆魄，两箱合计每次约 200 ~ 350 铜或胆魄。",
      "在「墓窟与Boss」页点击记录双箱开箱时间，满 8 小时自动提示已装满。"
    ],
    tips: [
      "若刚显示装满时按 E 提示空箱，不要走开，等几秒再按 E 即可正常拾取。",
      "若顺路刷怪或挑战 Boss，战死不掉背包与铜币，随身胆魄会留在倒下处可回去捡回。"
    ],
    tone: "danger"
  },
  {
    id: "wild-hemp",
    rank: "🌱 0.132.11 零成本",
    title: "主岛城中 12 株野生麻零成本采集",
    hourlyRange: "零成本无冷却 · 大幅省下造船/道具开支",
    risk: "零风险（主城草坪巡游即采）",
    summary: "Aldanórë 城中绿地（街道、广场与地块外草坪，地图上不标记）长出 12 株野生麻，成熟按 E 直接得麻 + 麻籽。",
    steps: [
      "在主岛 Aldanórë 城内街道、广场及地块外公共草坪巡游寻找野生麻（地图上不标点）。",
      "成熟后按 E 直接收获「麻 + 麻籽」，无冷却可连续采摘。",
      "采摘后过一段时间会在城中草坪别处重生，日常路过顺手收割即可。",
      "优先用于制作帆布/麻绳（造船）、铁质提灯、麻布绷带、割胶工具与 Thole 帐篷。"
    ],
    tips: [
      "配合高轮自行车（10~15 铜/15 分钟）在城中草坪巡采效率极高，彻底摆脱海滨商行抢麻籽的瓶颈。"
    ],
    tone: "ok"
  },
  {
    id: "starter",
    rank: "🥉 新手冷启动",
    title: "前 30 分钟快速起手",
    hourlyRange: "过渡期（目标置办工具与扩包）",
    risk: "极低",
    summary: "不要直卖原木也不要死磕主城 T4。顺手采城中野生麻，迅速做篝火包换启动资金，尽快升级到锯木烧炭与双宝箱循环。",
    steps: [
      "砍树攒原木 → 两根合一个篝火包卖约 3 铜（比直卖多 50%），顺路采城中野生麻攒麻与麻籽。",
      "优先置办伐木斧 / 鹤嘴镐 / 铁质提灯，再去仓库找 Pelendur 扩容背包。",
      "有提灯后立刻加入「苍火墓窟双宝箱每 8 小时」白捡循环，并转森林岛烧炭或去清泉岛割胶。"
    ],
    tips: [
      "避坑清单：直卖原木、直卖铁矿、跨岛倒卖熟咖啡、盲目把紧缺亚麻贱卖给艾达。"
    ],
    tone: "warn"
  }
];
