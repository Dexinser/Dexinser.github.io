export type LandmarkCategory = "shop" | "work" | "port" | "land";

export interface IslandLandmark {
  id: string;
  islandSlug: string;
  name: string;
  short: string;
  cat: LandmarkCategory;
  x: number;
  z: number;
  desc: string;
}

export const LANDMARKS: IslandLandmark[] = [
  // 日之地 / 太阳岛 (Anarnórë)
  {
    id: "cafe",
    islandSlug: "anarnore",
    name: "风塔咖啡馆（劳夫）",
    short: "☕ 咖啡馆(劳夫)",
    cat: "shop",
    x: 2622,
    z: 1929,
    desc: "卖咖啡种子 8 铜（现实每个整点补 5 袋），熟豆固定收 12 铜；NPC 劳夫坐在露台右端，距太阳岛渡口正南仅约 30m。"
  },
  {
    id: "air3",
    islandSlug: "anarnore",
    name: "配重场飞艇坪",
    short: "✈️ 飞艇坪",
    cat: "port",
    x: 2812,
    z: 1960,
    desc: "往返主岛（森林岛）的 Halcyne 飞艇起降场（30 铜，飞 10 分钟，雨雾大风停飞）。"
  },
  {
    id: "green",
    islandSlug: "anarnore",
    name: "鸽井绿地（种咖啡）",
    short: "🌱 鸽井绿地",
    cat: "work",
    x: 2935,
    z: 2020,
    desc: "全图唯一能种咖啡豆的草地（现实 10 分钟成熟，熟了谁都能收，记得守在旁边）。"
  },
  {
    id: "bench3",
    islandSlug: "anarnore",
    name: "细木工作台",
    short: "🔨 工作台",
    cat: "work",
    x: 2913,
    z: 2024,
    desc: "做斧头和镐；太阳岛没有锯木厂，木料需自带。"
  },
  {
    id: "furnace3",
    islandSlug: "anarnore",
    name: "熔炉（绿地旁）",
    short: "🔥 熔炉",
    cat: "work",
    x: 2967,
    z: 1992,
    desc: "可炼铁、炼金、烧木炭（注意：不能烘咖啡豆，烘豆请去南边烘焙馆）。"
  },
  {
    id: "roast",
    islandSlug: "anarnore",
    name: "烘焙馆",
    short: "🫘 烘焙馆",
    cat: "work",
    x: 2702,
    z: 2158,
    desc: "长街西侧带烟囱的平房。1 块木炭一炉最多烘 16 袋生豆，耗时 2 分钟。"
  },
  {
    id: "plaza3",
    islandSlug: "anarnore",
    name: "登岸广场",
    short: "⚓ 登岸广场",
    cat: "port",
    x: 2664,
    z: 1924,
    desc: "下渡船后的广场，Mareta 镇子由此往南沿长街展开。"
  },

  // 树之地 / 主岛 (Aldanórë)
  {
    id: "edda",
    islandSlug: "aldanore",
    name: "海滨商行（艾达）",
    short: "🏪 艾达商行",
    cat: "shop",
    x: -104,
    z: 1051,
    desc: "0.132.11 起橱窗/木架/柜台全量陈列，收购价随游戏日夜每日浮动（收木炭/铁锭/铁板/金锭/生胶及提灯等工艺品）；游戏日 04:25 前后补货，对着货架按 E 购买。"
  },
  {
    id: "store",
    islandSlug: "aldanore",
    name: "升石货栈（佩伦杜尔仓库）",
    short: "📦 货栈仓库",
    cat: "shop",
    x: 224,
    z: 989,
    desc: "免费存取（起步 80 格），也可花铜币扩容背包与仓库。"
  },
  {
    id: "furnace",
    islandSlug: "aldanore",
    name: "熔炉 & 木匠工作台",
    short: "🔥 熔炉/工作台",
    cat: "work",
    x: 422,
    z: 934,
    desc: "烧炭、炼铁/金锭、免费做伐木斧与鹤嘴镐等工具。"
  },
  {
    id: "saw",
    islandSlug: "aldanore",
    name: "苍鹭锯木厂",
    short: "🪵 锯木厂",
    cat: "work",
    x: 400,
    z: 969,
    desc: "1 根原木出 2 块木板（约 1 分钟），成品在东头装货台落下记得马上捡。"
  },
  {
    id: "rope",
    islandSlug: "aldanore",
    name: "制绳坊",
    short: "🪢 制绳坊",
    cat: "work",
    x: 590,
    z: 895,
    desc: "1 份麻做 1 根麻绳（免费，约 1 分钟）。"
  },
  {
    id: "sail",
    islandSlug: "aldanore",
    name: "制帆坊",
    short: "⛵ 制帆坊",
    cat: "work",
    x: 632,
    z: 918,
    desc: "2 份麻做 1 张船帆（免费，约 1 分钟）。"
  },
  {
    id: "yard",
    islandSlug: "aldanore",
    name: "伊文船厂",
    short: "🚢 造船厂",
    cat: "shop",
    x: 204,
    z: 1268,
    desc: "订造私人帆船（Bette / Tenma / Serein / Vesper）。"
  },
  {
    id: "air1",
    islandSlug: "aldanore",
    name: "鲸背草坪飞艇坪",
    short: "✈️ 飞艇坪",
    cat: "port",
    x: 820,
    z: 1180,
    desc: "往返太阳岛（日之地）的 Halcyne 飞艇起降场（30 铜，飞 10 分钟）。"
  },
  {
    id: "greatbench",
    islandSlug: "aldanore",
    name: "大工工作台",
    short: "🛠️ 大工工作台",
    cat: "work",
    x: -442,
    z: 652,
    desc: "位于苍火墓窟入口 (-415, 626) 外西南侧火炬旁，海拔约 24m；与木匠/细木/集市工作台共用 17 张全量图纸（含割胶工具、留言簿），免费制作不收钱。"
  },

  // 火之石 (Nárondo)
  {
    id: "land-vn",
    islandSlug: "narondo",
    name: "北湾靠岸点",
    short: "⚓ 北湾靠岸",
    cat: "land",
    x: -1952,
    z: -4971,
    desc: "去 T3 约 1 分钟、T2 约 2 分钟、T4 约 4 分钟，比停南岸省事。"
  },
  {
    id: "land-vs",
    islandSlug: "narondo",
    name: "南岸靠岸点",
    short: "⚓ 南岸靠岸",
    cat: "land",
    x: -1408,
    z: -2980,
    desc: "从主岛北岸来最快，步行至 T4 约 6 分钟。"
  },

  // 冰之地 (Helkanórë)
  {
    id: "land-ice-s",
    islandSlug: "helkanore",
    name: "南岸三洞停船位",
    short: "⚓ 南岸推荐泊位",
    cat: "land",
    x: -4580,
    z: -1340,
    desc: "一站覆盖 T4 / T2 / T3（共 28 脉），循环跑洞最省时间。"
  },
  {
    id: "land-ice-nw",
    islandSlug: "helkanore",
    name: "西北 T1 停船位",
    short: "⚓ 西北 T1 泊位",
    cat: "land",
    x: -5120,
    z: -2560,
    desc: "距冰岛 T1 洞口仅约 200m 平路。"
  }
];

const BY_ID = new Map<string, IslandLandmark>(LANDMARKS.map((lm) => [lm.id, lm]));

export function getLandmarksForIsland(slug: string): IslandLandmark[] {
  return LANDMARKS.filter((lm) => lm.islandSlug === slug);
}

export function getLandmarkById(id: string): IslandLandmark | undefined {
  return BY_ID.get(id);
}
