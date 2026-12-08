# AI 实操指南

本地部署大模型 + 数字员工分工协作的实操内容站。免费教程引流，付费课程变现，AI 每日自动更新情报。

## 技术栈

- **Astro**：静态站，SEO / 性能好，`npm run build` 出纯静态文件。
- **Markdown 内容**：教程在 `src/content/tutorials/`，资讯在 `src/content/news/`。
- **定时任务**：GitHub Actions 每日抓 RSS + Claude 汇总 → 自动提交；每周生成 AI 教程草稿并开 PR。
- **SEO**：自动生成 `sitemap.xml`、`rss.xml`、`robots.txt`、canonical / Open Graph / JSON-LD；部署后由 IndexNow 主动推送（Bing 等）。
- **部署**：Cloudflare Pages（免费），push 即自动构建。

## 本地开发

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # 产出到 dist/
npm run preview    # 预览构建结果
npm run news       # 手动抓一次资讯（可选设 ANTHROPIC_API_KEY）
```

## 写教程

在 `src/content/tutorials/` 新建 `.md`，frontmatter：

```yaml
---
title: "标题"
description: "一句话摘要"
publishDate: 2026-12-08
tags: ["本地部署"]
draft: false
free: true
---
```

> **重要**：教程正文务必写你自己的实操记录（命令、输出、截图、踩坑），再让 AI 帮忙润色。纯 AI 生成的教程会露馅、砸口碑。当前两篇是骨架稿，标了「待补」。

### AI 自动写草稿（每周，需人工审）

`scripts/generate-article.mjs` 会从近 7 天资讯里选题，用 Claude（Sonnet）写一篇教程草稿，frontmatter 默认 `draft: true`（不会上线）。GitHub Actions 每周一自动把它提交到新分支并开 **草稿 PR**——你在 PR 里审怎么改都行，确认后把 `draft: true` 改成 `false` 再合并即发布。AI 负责生产，你负责把关。

## AI 自动更新情报

- 脚本：`scripts/fetch-news.mjs`，抓国内可达的真 RSS：量子位、雷峰网、IT之家、爱范儿、少数派、奇客 Solidot。
- 综合科技源按关键词过滤（本地 LLM / 大模型 / Agent / 数字员工等），AI 垂直源不过滤。
- 设了 `ANTHROPIC_API_KEY`：调 Claude（Haiku）生成中文分组要点。
- 没设：退回原始标题汇总，保证能跑。
- 换信息源：改脚本里的 `FEEDS` 数组（`filter: true` 表示需要关键词命中）。

## 部署上线（Cloudflare Pages，免费）

1. **建仓库**：GitHub 新建仓库 → `git init` / push 本项目到默认分支 `main`。
2. **接 Cloudflare Pages**：Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git → 选仓库。
   - 构建命令：`npm run build`；输出目录：`dist`；框架可留空或选 Astro。
   - 环境变量：`SITE_URL` = 你的站点地址（首次部署后形如 `https://<项目名>.pages.dev`，也可以绑定自定义域名后改成正式域名）。同时建议加 `NODE_VERSION=22`。
3. **配 GitHub 自动化**：仓库 Settings → Secrets and variables → Actions：
   - Secrets 新增 `ANTHROPIC_API_KEY`（Claude API key，两条自动写作流水线都需要）。
   - Variables 新增 `SITE_URL`，值与 Cloudflare 里的一致（IndexNow 推送用）。
4. **自动化时间表**（北京时间）：
   - 每天 09:17 抓资讯 → 提交 → Cloudflare Pages 自动重新部署。
   - 每天 09:47 IndexNow 把 sitemap 里的页面推给 Bing 等搜索引擎。
   - 每周一 10:23 生成一篇 AI 教程草稿并开 PR，等你审阅合并。
   - 想马上试：Actions 页面点 **Run workflow** 手动触发。
5. **自定义域名（可选）**：Cloudflare Pages → 项目 → Custom domains 绑定；绑好后把 `SITE_URL`（Pages 环境变量 + GitHub Variables）改成新域名。

费用：Cloudflare Pages 免费额度对个人博客绰绰有余；GitHub Actions 对公开仓库免费；域名约 ¥70/年；Claude API 按量计费（日常约每月几元）。百度主动推送需要百度搜索资源平台的 token，当前未接；先把 sitemap 提交到百度搜索资源平台即可。

## 变现

`src/pages/courses.astro` 里有购买按钮占位（`BUY_LINK` / `CONTACT_LINK`）。建议先外链到小报童 / 知识星球 / 爱发电，省掉自建支付和会员系统；有量后再考虑独立站支付。
