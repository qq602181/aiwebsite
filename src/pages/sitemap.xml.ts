import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL('https://ai-guide.pages.dev');
  const paths = new Set(['/', '/tutorials/', '/news/', '/courses/']);

  for (const t of await getCollection('tutorials', ({ data }) => !data.draft)) {
    paths.add(`/tutorials/${t.id}/`);
  }
  for (const n of await getCollection('news')) {
    paths.add(`/news/${n.id}/`);
  }

  const urls = [...paths]
    .map((p) => `  <url><loc>${new URL(p, base).href}</loc></url>`)
    .join('\n');
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
