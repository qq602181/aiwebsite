// 部署完成后把 sitemap 里的 URL 推送给 IndexNow（Bing 等）。
// 需要环境变量 SITE_URL；未设置时静默跳过，不影响其他流水线。
const KEY = 'ca2ee6ab0ca4f719c53b5407ac6ad1a3';

const siteUrl = process.env.SITE_URL;
if (!siteUrl) {
  console.log('[indexnow] 未设置 SITE_URL，跳过。');
  process.exit(0);
}

// SITE_URL 是部署根地址（如 https://qq602181.github.io/aiwebsite/）
const base = new URL(siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`);

let urls = [];
try {
  const res = await fetch(new URL('sitemap.xml', base), {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ai-tutorial-site/1.0)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
} catch (e) {
  // 部署可能还没生效，不必让 workflow 变红
  console.warn(`[indexnow] 拉取 sitemap 失败：${e.message}`);
  process.exit(0);
}

if (urls.length === 0) {
  console.log('[indexnow] sitemap 里没有 URL，跳过。');
  process.exit(0);
}

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({
    host: base.host,
    key: KEY,
    keyLocation: new URL(`${KEY}.txt`, base).href,
    urlList: urls.slice(0, 10000),
  }),
});

console.log(`[indexnow] HTTP ${res.status}，提交 ${urls.length} 个 URL（host=${base.host}）。`);
