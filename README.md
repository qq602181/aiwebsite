# AI 实操指南

本地部署大模型 + 数字员工分工协作的实操内容站。免费教程引流，付费课程变现，AI 每日自动更新情报。

## 技术栈

- **Astro**：静态站，SEO / 性能好，`npm run build` 出纯静态文件。
- **Markdown 内容**：教程在 `src/content/tutorials/`，资讯在 `src/content/news/`，数字员工日志在 `src/content/logs/`。
- **定时任务**：GitHub Actions 每日抓 RSS + Claude 汇总 → 自动提交；每周生成 AI 教程草稿并开 PR。
- **数字员工日志**：`/log/` 栏目，流水线每次抓取/发布都会往 `src/content/logs/` 追加一条运行记录，公开显示这支数字员工每天做了什么。
- **SEO**：自动生成 `sitemap.xml`、`rss.xml`、`robots.txt`、canonical / Open Graph / JSON-LD；部署后由 IndexNow 主动推送（Bing 等）。
- **部署**：GitHub Pages（免费），push 到 `main` 自动构建部署：https://qq602181.github.io/aiwebsite/

## 本地开发

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # 产出到 dist/
npm run preview    # 预览构建结果
npm run news       # 手动抓一次资讯（可选设 DEEPSEEK_API_KEY 或 ANTHROPIC_API_KEY）
```

## 写教程

在 `src/content/tutorials/` 新建 `.md`，frontmatter：

```yaml
---
title: "标题"
description: "一句话摘要"
publishDate: 2026-12-08
tags: ["本地部署"]
keyword: "目标搜索词"   # 可选，用于文章结构化数据
draft: false
free: true
---
```

> **重要**：教程正文务必写你自己的实操记录（命令、输出、截图、踩坑），再让 AI 帮忙润色。纯 AI 生成的教程会露馅、砸口碑。当前两篇是骨架稿，标了「待补」。

### 内容工厂（每周，需人工审）

每周一 GitHub Actions 跑「内容工厂」，产出一个 **草稿 PR**，你审核后合并即发布。AI 负责生产，你负责把关。

- **选题库**：`data/topics.json` 里排着一串待写选题（`id` / `title` / `keyword` / `tags` / `brief`）。`scripts/generate-article.mjs` 每次取第一个「还没写成教程」的选题来写，写完就换下一个。选题库写完会自动退回从近 7 天资讯里选题。**想加选题就改这个文件。**
- **教程草稿**：结合选题的目标关键词写 1000~1600 字，自动带 1~2 处指向已有教程的内链（利于 SEO），frontmatter 默认 `draft: true`（不会上线）。审阅修改后把 `draft: true` 改成 `draft: false` 再合并即发布。
- **多平台分发**：`scripts/distribute.mjs` 会把**已发布**的教程改写为公众号 / 小红书 / X thread / 知识星球四份草稿，放在 `distribution/<slug>/`，供你手动复制到各平台发布。已分发过的记在 `data/distributed.json`，不会重复花钱。

> 这些都需要仓库里配置大模型 API 密钥：`DEEPSEEK_API_KEY`（推荐，便宜、国内直连）或 `ANTHROPIC_API_KEY`（见下文「部署上线」），否则自动跳过。

## AI 自动更新情报

- 脚本：`scripts/fetch-news.mjs`，抓国内可达的真 RSS：量子位、雷峰网、IT之家、爱范儿、少数派、奇客 Solidot。
- 综合科技源按关键词过滤（本地 LLM / 大模型 / Agent / 数字员工等），AI 垂直源不过滤。
- 设了 `DEEPSEEK_API_KEY`（优先）或 `ANTHROPIC_API_KEY`：调用大模型生成中文分组要点。
- 都没设：退回原始标题汇总，保证能跑。
- 每次运行都会往 `src/content/logs/YYYY-MM-DD.md` 写一条运行日志（抓了多少源、多少条、是否用大模型汇总），在 `/log/` 栏目公开展示。
- 换信息源：改脚本里的 `FEEDS` 数组（`filter: true` 表示需要关键词命中）。

## 部署上线（GitHub Pages，免费，全自动）

站点通过 `.github/workflows/deploy-pages.yml` 部署，push 到 `main` 即自动构建发布到 https://qq602181.github.io/aiwebsite/ 。

1. **唯一需要手动配置的（可选）**：仓库 Settings → Secrets and variables → Actions → Secrets 新增一个密钥：
   - `DEEPSEEK_API_KEY`（推荐：国内直连、比 Claude 便宜很多，来自 https://platform.deepseek.com），或
   - `ANTHROPIC_API_KEY`（Claude API key，来自 https://console.anthropic.com）。
   - 两个都设时优先用 DeepSeek；不配置也能跑：每日资讯会退回原始标题汇总，且不生成 AI 教程草稿。
2. **自动化时间表**（北京时间）：
   - 每天 09:17 抓资讯 → 提交 → 同一 workflow 内直接构建部署（机器人推送不会触发其它 workflow）。
   - 每天 09:47 IndexNow 把 sitemap 里的页面推给 Bing 等搜索引擎（默认用 Pages 地址，可用仓库变量 `SITE_URL` 覆盖）。
   - 每周一 10:23「内容工厂」：按选题库写一篇教程草稿 + 为已发布教程生成多平台改写稿，合成一个草稿 PR，等你审阅合并后自动部署。
   - 想马上试：Actions 页面点 **Run workflow** 手动触发。
3. **自定义域名（可选）**：仓库 Settings → Pages → Custom domain 绑定；然后更新 `astro.config.mjs` 的 `site`/`base`、以及仓库变量 `SITE_URL`。
4. **换回 Cloudflare Pages 等根路径部署**：去掉 `astro.config.mjs` 里的 `base`，并把 `src/lib/paths.ts` 的 `basePath` 保持为 `/` 即可（代码已兼容无子路径的部署）。

费用：GitHub Pages 与公开仓库的 Actions 全部免费；域名约 ¥70/年；大模型 API 按量计费（DeepSeek 日常约每月几毛~几元，Claude 略高）。百度主动推送需要百度搜索资源平台的 token，当前未接；先把 sitemap 提交到百度搜索资源平台即可。

## 变现

`src/pages/courses.astro` 里有购买按钮占位（`BUY_LINK` / `CONTACT_LINK`）。建议先外链到小报童 / 知识星球 / 爱发电，省掉自建支付和会员系统；有量后再考虑独立站支付。
