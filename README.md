# V2EX WORLD 矿脉海图与赚钱攻略 (`v2ex-world-atlas`)

面向 **V2EX WORLD** 玩家的纯静态、可扩展、可分享的实用工具站，已部署至 GitHub Pages：`https://dexinser.github.io/`。

## 核心功能

1. **矿脉监测（7 岛 / 14 矿道 / 120 铁矿脉）**
   - 三级缩放实测坐标 SVG 海图（七岛总览 → 单岛矿道分布 → 单矿道剖面放大），点击节点 1 键打卡。
   - 支持一键打开官方 `/world/state` 并通过全局 `Cmd+V` 粘贴 / 拖拽 `.json` 自动解析同步。
   - 一键生成 `#s=...` 压缩分享链接，朋友打开即看实时倒计时。
   - 错相推荐与可选 `-90s` / `-15s` 提示音。
2. **赚钱攻略 & 艾达收购价目表**
   - 汇总社区 `0.90.4` 实测最优赚钱路线（森林岛烧炭 `180~250 铜/h` vs 大船三角挖矿峰值 `500~1,000 铜/h`）。
   - 内置**加工收益速算器**（实时对比直接卖原料 vs 加工后净收益及燃料成本）。
   - 可搜索、可按分类筛选、可本地自定义编辑「改价」的艾达（Ada）收购价目表。
3. **七岛百科**
   - 展示全图 7 座岛屿地理数据、港口坐标、地块/树/石数量与洞口直线间距矩阵。
4. **扩展中心**
   - 预留渡船、飞艇、商行、收益账本等模块插槽，自动记录 `/world/state` 中检测到的额外字段。

## 仓库分支说明（Dexinser.github.io）

- **`main`**：可编辑的 Vite + TypeScript 源码分支（日常开发、新增模块都在此分支）。
- **`master`**：GitHub Pages 线上静态产物分支（`dist/` + `.nojekyll`），由脚本自动发布。
- **`archive/legacy-site`**：归档保存的原 `Dexinser.github.io` 旧页面与历史本地未提交修改。

## 本地开发与一键发布

```bash
pnpm install
pnpm dev            # 本地预览 http://localhost:5173
pnpm test           # 运行单元测试
pnpm typecheck      # TypeScript 严格检查
pnpm build          # 构建纯静态产物到 dist/
pnpm sync-data      # 游戏地图更新后重新拉取官方 CDN 数据
pnpm publish:master # 构建并自动发布静态产物到 master 分支（触发 GitHub Pages 更新）
```

> 另附 `.github/workflows/deploy-pages.yml`：若以后在 GitHub 仓库 `Settings -> Pages -> Source` 中改为 `GitHub Actions`，推送到 `main` 即可全自动部署。

## 维护经济价目数据

- 编辑 [src/data/economyData.ts](src/data/economyData.ts) 即可更新默认艾达价目与赚钱路线。
- 玩家也可直接在网页「赚钱攻略 → 艾达收购价表」里点击 **「改价」** 临时记录最新动态价格（存储在浏览器 `localStorage`）。

## 新增功能模块

在 `src/modules/` 新建文件导出 `AtlasModule`，并在 `src/modules/registry.ts` 的 `modules` 数组中注册即可自动生成顶部标签页。
