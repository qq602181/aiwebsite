import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { basePath } from '../lib/paths';

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL('https://qq602181.github.io');
  const root = new URL(basePath, base); // 建在 /aiwebsite/ 之下
  const toAbs = (p: string) => new URL(p.replace(/^\//, ''), root).href;
  const paths = new Set(['/', '/tutorials/', '/news/', '/log/', '/courses/']);

  for (const t of await getCollection('tutorials', ({ data }) => !data.draft)) {
    paths.add(`/tutorials/${t.id}/`);
  }
  for (const n of await getCollection('news')) {
    paths.add(`/news/${n.id}/`);
  }

  const urls = [...paths]
    .map((p) => `  <url><loc>${toAbs(p)}</loc></url>`)
    .join('\n');
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
