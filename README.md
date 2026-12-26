# V2EX WORLD 矿脉海图与赚钱攻略 (`v2ex-world-atlas`)

面向 **V2EX WORLD** 玩家的纯静态、可扩展、可分享的实用工具站，已部署至 GitHub Pages：`https://dexinser.github.io/`。

## 核心功能

1. **矿脉监测（7 岛 / 14 矿道 / 120 铁矿脉）**
   - 三级缩放实测坐标 SVG 海图（七岛总览 → 单岛矿道分布 → 单矿道剖面放大），点击节点 1 键打卡。
   - 网页启动时及每 60 秒自动拉取同源 `./state.json`；超过预计刷新 `10 分钟` 或快照偏旧 `20 分钟` 的矿脉会自动标为 **「待核实」**，避免误显示为全部可挖。
   - 支持一键打开官方 `/world/state`（已适配单次 8 矿道上限，分 2 批复制粘贴即可更新全图 120 脉）。
   - 一键生成 `#s=...` 压缩分享链接，错相推荐与可选 `-90s` / `-15s` 提示音。
2. **赚钱攻略 & 艾达收购价目表**
   - 汇总社区 `0.90.4` 最稳/最快路线（森林岛烧炭 `180~250 铜/h` vs 大船三角挖矿峰值 `500~1,000 铜/h`）。
   - 内置加工收益速算器与可搜索/可改价艾达（Ada）收购价表。
3. **七岛百科 & 扩展中心**
   - 展示全图 7 岛地理数据、港口坐标、洞口间距矩阵及可扩展模块插槽。

## 自动实时同步方案（安全零泄露）

> **切勿将任何 Cookie 写入仓库代码！** 官方 `edge.v2ex.com/world/state` 实测只需最小 Cookie：`A2=...; A2O=...; PB3_SESSION=...`（**不需要 `cf_clearance`**）。

### 方案 1（零成本，推荐）：GitHub Actions 每 5 分钟自动更新 `state.json`

1. 打开仓库 `Settings → Secrets and variables → Actions → New repository secret`。
2. Name 填 **`V2EX_WORLD_COOKIE`**，Value 填你的最小 Cookie 字符串：`A2=...; A2O=...; PB3_SESSION=...`。
3. 切到仓库 `Actions` 页面，点击 `Sync Live Ore State → Run workflow` 立即测试一次。
   - 之后 GitHub Actions 会定时拉取脱敏的 `ore` / `gold` 时间戳并写入 `master` 分支的 `state.json`；
   - **安全白名单**：`scripts/fetch-live-state.mjs` 只保存 `{ syncedAt, serverNow, coveredTunnels, ore, gold }`，绝不写入任何个人数据或 Cookie。

### 方案 2（进阶，30 秒准实时）：Cloudflare Workers 边缘缓存中转

如果觉得 GitHub Actions `5~15` 分钟间隔不够快，可免费部署自带的 Worker：

```bash
cd workers/state-relay
npx wrangler secret put V2EX_WORLD_COOKIE
npx wrangler deploy
```

然后把生成的 Worker URL 填入网页右上角 **「设置 → 只读 JSON 接口 URL」** 即可实现 30 秒准实时自动轮询。

## 仓库分支说明

- **`main`**：可编辑的 Vite + TypeScript 源码分支。
- **`master`**：GitHub Pages 线上静态产物分支（`dist/` + `state.json` + `.nojekyll` + `sync-ore-state.yml`）。
- **`archive/legacy-site`**：归档保存的原 `Dexinser.github.io` 旧页面与历史本地修改。

## 本地开发与发布

```bash
pnpm install
pnpm dev            # 本地预览 http://localhost:5173
pnpm test           # 运行单元测试
pnpm typecheck      # TypeScript 严格检查
pnpm build          # 构建静态产物到 dist/
pnpm sync-data      # 重新拉取官方静态地图数据
pnpm publish:master # 构建并安全发布到 master（自动保留更新的 state.json）
```
