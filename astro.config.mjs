// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  // 部署后在 Cloudflare Pages / GitHub Actions 中设置 SITE_URL，sitemap、RSS、canonical 都依赖它
  site: process.env.SITE_URL ?? 'https://ai-guide.pages.dev',
});
