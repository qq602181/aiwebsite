import type { APIRoute } from 'astro';
import { basePath } from '../lib/paths';

export const GET: APIRoute = ({ site }) => {
  const base = site ?? new URL('https://qq602181.github.io');
  const sitemapUrl = new URL(`${basePath}sitemap.xml`, base).href;
  const body = `User-agent: *\nAllow: /\n\nSitemap: ${sitemapUrl}\n`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
