import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { basePath } from '../lib/paths';

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL('https://qq602181.github.io');
  const root = new URL(basePath, base);
  const toAbs = (p: string) => new URL(p.replace(/^\//, ''), root).href;

  const tutorials = (await getCollection('tutorials', ({ data }) => !data.draft)).map(
    (t) => ({
      title: t.data.title,
      description: t.data.description,
      url: toAbs(`/tutorials/${t.id}/`),
      date: t.data.publishDate,
    })
  );
  const news = (await getCollection('news')).map((n) => ({
    title: n.data.title,
    description: 'AI 每日情报自动汇总。',
    url: toAbs(`/news/${n.id}/`),
    date: n.data.date,
  }));

  const items = [...tutorials, ...news]
    .sort((a, b) => b.date.valueOf() - a.date.valueOf())
    .slice(0, 50);

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>AI 实操指南</title>
    <link>${root.href}</link>
    <description>本地部署大模型、搭建数字员工团队的实操教程与每日情报。</description>
    <language>zh-CN</language>
${items
  .map(
    (it) => `    <item>
      <title>${esc(it.title)}</title>
      <link>${it.url}</link>
      <description>${esc(it.description)}</description>
      <pubDate>${it.date.toUTCString()}</pubDate>
      <guid>${it.url}</guid>
    </item>`
  )
  .join('\n')}
  </channel>
</rss>
`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
};
