// 每日 AI 情报：抓 RSS →（可选）Claude 汇总 → 写入 src/content/news/YYYY-MM-DD.md
// 有 ANTHROPIC_API_KEY 就生成中文分组要点；没有就退回原始标题汇总，保证能跑。
import { promises as fs } from 'node:fs';
import path from 'node:path';

const NEWS_DIR = path.resolve('src/content/news');
const LOGS_DIR = path.resolve('src/content/logs');

// 只选国内可达、且返回真 RSS 的源。AI 专属源不过滤；综合科技源用关键词过滤降噪。
const FEEDS = [
  { url: 'https://www.qbitai.com/rss', filter: false }, // 量子位（AI）
  { url: 'https://www.leiphone.com/feed', filter: true }, // 雷峰网
  { url: 'https://www.ithome.com/rss/', filter: true }, // IT之家
  { url: 'https://www.ifanr.com/feed', filter: true }, // 爱范儿
  { url: 'https://sspai.com/feed', filter: true }, // 少数派
  { url: 'https://www.solidot.org/index.rss', filter: true }, // 奇客 Solidot
];

const KEYWORDS = [
  'ai', 'aigc', 'llm', 'gpt', 'ollama', 'claude', 'gemini', 'llama', 'mistral',
  'deepseek', 'sora', 'rag', 'chatgpt', 'openai', 'anthropic', 'agent',
  '大模型', '模型', '智能体', '通义', '文心', '豆包', 'kimi', '生成式',
  '深度学习', '机器学习', '神经网络', '推理', '微调', '部署', '数字员工',
  '多模态', '具身', '机器人', '芯片',
];

function isRelevant(it) {
  const t = (it.title || '').toLowerCase();
  return KEYWORDS.some((k) =>
    /^[a-z0-9]+$/.test(k) ? new RegExp(`\\b${k}\\b`).test(t) : t.includes(k)
  );
}

const UA = 'Mozilla/5.0 (compatible; ai-tutorial-site/1.0)';

function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function pick(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? decode(m[1]) : '';
}

async function fetchFeed(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const items = [];

    for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
      const b = m[0];
      items.push({ title: pick(b, 'title'), link: pick(b, 'link'), date: pick(b, 'pubDate') });
    }
    for (const m of xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)) {
      const b = m[0];
      const linkMatch = b.match(/<link[^>]*href="([^"]+)"/i);
      items.push({ title: pick(b, 'title'), link: linkMatch ? linkMatch[1] : '', date: pick(b, 'updated') });
    }
    return items.filter((it) => it.title && it.link);
  } catch (e) {
    console.warn(`[skip] ${url} -> ${e.message}`);
    return [];
  }
}

function dedupe(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (seen.has(it.link)) continue;
    seen.add(it.link);
    out.push(it);
  }
  return out;
}

async function summarizeWithClaude(items, date) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;

  const list = items
    .slice(0, 18)
    .map((it, i) => `${i + 1}. ${it.title} — ${it.link}`)
    .join('\n');

  const body = {
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1400,
    system:
      '你是一名中文技术资讯编辑，读者关心「本地部署大模型」和「AI Agent / 数字员工 / 多智能体协作」。' +
      '请把给定条目按主题分成 2-3 组，每组用 1-2 句中文写要点，并保留原文链接（Markdown 链接格式）。' +
      '只基于给定标题和链接，不要编造事实或细节。只输出 Markdown 正文，不要重复大标题。',
    messages: [{ role: 'user', content: `日期：${date}\n以下是候选条目：\n${list}` }],
  };

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    console.warn(`[claude] HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return null;
  }

  const data = await res.json();
  const text = (data.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  return text || null;
}

async function writeLog(date, title, text) {
  try {
    await fs.mkdir(LOGS_DIR, { recursive: true });
    const file = path.join(LOGS_DIR, `${date}.md`);
    const frontmatter = `---\ndate: ${date}\ntitle: ${JSON.stringify(title)}\n---\n\n`;
    await fs.writeFile(file, frontmatter + text + '\n', 'utf8');
    console.log(`[log] 已写入 ${path.relative(process.cwd(), file)}`);
  } catch (e) {
    console.warn(`[log] 写入失败：${e.message}`);
  }
}

function fallbackMarkdown(items) {
  const lines = items.slice(0, 18).map((it) => `- [${it.title}](${it.link})`);
  return (
    '> 本次未配置 Claude API，以下为原始标题汇总。设置环境变量 ANTHROPIC_API_KEY 即可自动生成中文要点。\n\n' +
    lines.join('\n')
  );
}

async function main() {
  const date = new Date().toISOString().slice(0, 10);
  const batches = await Promise.all(
    FEEDS.map(async (f) => {
      const items = await fetchFeed(f.url);
      const kept = f.filter ? items.filter(isRelevant) : items;
      console.log(`[feed] ${f.url} -> 抓到 ${items.length} 条，保留 ${kept.length}`);
      return kept.slice(0, 15);
    })
  );
  const all = dedupe(batches.flat());

  if (all.length === 0) {
    console.log('[news] 没有抓到任何条目（可能网络受限），跳过写入。');
    await writeLog(
      date,
      '今日未抓到资讯',
      '本次从 6 个信息源抓取后没有得到可用条目（可能网络受限），已跳过发布。'
    );
    return;
  }

  const summary = await summarizeWithClaude(all, date);
  const body = summary || fallbackMarkdown(all);
  const frontmatter = `---\ntitle: "AI 情报速览 · ${date}"\ndate: ${date}\n---\n\n`;

  await fs.mkdir(NEWS_DIR, { recursive: true });
  const file = path.join(NEWS_DIR, `${date}.md`);
  await fs.writeFile(file, frontmatter + body + '\n', 'utf8');
  console.log(`[news] 已写入 ${path.relative(process.cwd(), file)}（${all.length} 条候选）`);

  await writeLog(
    date,
    '每日情报已更新',
    `从 ${FEEDS.length} 个信息源抓取并去重后得到 ${all.length} 条候选资讯，` +
      `${summary ? '已由 Claude 汇总为中文要点' : '未配置 Claude API，回退为原始标题汇总'}，` +
      `已发布《AI 情报速览 · ${date}》。`
  );
}

main().catch((e) => {
  console.error('[news] 失败：', e);
  process.exit(1);
});
