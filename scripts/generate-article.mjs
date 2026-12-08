// 每周自动生成一篇教程草稿（draft: true），写入 src/content/tutorials/。
// 选题来自近 7 天抓到的资讯。草稿不会上线，由 workflow 开 PR 供人工审阅。
// 需要 ANTHROPIC_API_KEY；没有则直接跳过。
import { promises as fs } from 'node:fs';
import path from 'node:path';

const NEWS_DIR = path.resolve('src/content/news');
const TUTORIAL_DIR = path.resolve('src/content/tutorials');
const MODEL = 'claude-sonnet-4-6';
const TODAY = new Date().toISOString().slice(0, 10);

async function readRecentNews(days = 7) {
  const files = (await fs.readdir(NEWS_DIR))
    .filter((f) => f.endsWith('.md'))
    .sort()
    .slice(-days);

  const items = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(NEWS_DIR, f), 'utf8');
    for (const m of text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g)) {
      items.push({ title: m[1].trim(), link: m[2] });
    }
  }

  const seen = new Set();
  return items
    .filter((it) => {
      if (seen.has(it.title)) return false;
      seen.add(it.title);
      return true;
    })
    .slice(0, 40);
}

async function readExistingTitles() {
  const files = (await fs.readdir(TUTORIAL_DIR)).filter((f) => f.endsWith('.md'));
  const titles = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(TUTORIAL_DIR, f), 'utf8');
    const m = text.match(/^title:\s*"?([^"\n]+)"?\s*$/m);
    if (m) titles.push(m[1].trim());
  }
  return titles;
}

function parseOutput(text) {
  const fields = {};
  const rest = [];
  let bodyStarted = false;
  for (const line of text.split('\n')) {
    if (!bodyStarted) {
      const m = line.match(/^(TITLE|SLUG|DESCRIPTION|TAGS):\s*(.*)$/);
      if (m) {
        fields[m[1]] = m[2].trim();
        continue;
      }
      if (/^---+$/.test(line.trim())) {
        bodyStarted = true;
        continue;
      }
    }
    rest.push(line);
  }
  return { ...fields, body: rest.join('\n').trim() };
}

async function main() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    console.log('[draft] 未配置 ANTHROPIC_API_KEY，跳过。');
    return;
  }

  const news = await readRecentNews(7);
  if (news.length === 0) {
    console.log('[draft] 近 7 天没有资讯可选题，跳过。');
    return;
  }

  const existing = await readExistingTitles();
  const newsList = news.map((it, i) => `${i + 1}. ${it.title} — ${it.link}`).join('\n');

  const body = {
    model: MODEL,
    max_tokens: 4096,
    system:
      '你是「AI 实操指南」的中文技术作者。站点读者想在自己的机器上部署本地大模型、搭建 AI Agent / 数字员工团队。' +
      '请从给定新闻中挑一个最值得展开成教程的主题，写一篇 800~1200 字的实操向文章。' +
      '要求：1) 结构清晰（背景 → 具体步骤/命令 → 注意事项）；2) 不编造具体版本号、价格或精确性能数字，不确定的地方写成「视环境而定」；' +
      '3) 不要提及「本文由 AI 生成」；4) 不要在文中重复输出 frontmatter。' +
      '严格按以下格式输出，不要包裹代码块：\n' +
      'TITLE: 中文标题\n' +
      'SLUG: 英文小写连字符 slug\n' +
      'DESCRIPTION: 不超过 60 字的一句话摘要\n' +
      'TAGS: 标签1,标签2,标签3\n' +
      '---\n' +
      '正文 Markdown',
    messages: [
      {
        role: 'user',
        content: `今天是 ${TODAY}。已有教程：${existing.join('；') || '无'}。\n\n本周候选资讯：\n${newsList}`,
      },
    ],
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
    console.error(`[draft] Claude HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    process.exit(1);
  }

  const data = await res.json();
  const text = (data.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();

  const out = parseOutput(text);
  if (!out.TITLE || !out.body) {
    console.error('[draft] 模型输出缺少 TITLE 或正文，放弃写入。');
    console.error(text.slice(0, 500));
    process.exit(1);
  }

  let slug = (out.SLUG || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!slug) slug = `ai-draft-${TODAY}`;
  if ((await fs.readdir(TUTORIAL_DIR)).includes(`${slug}.md`)) slug = `${slug}-${TODAY}`;

  const tags = (out.TAGS || '')
    .split(/[,，]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const desc = (out.DESCRIPTION || '').replace(/"/g, '');
  const title = out.TITLE.replace(/"/g, '');

  const frontmatter =
    `---\ntitle: "${title}"\ndescription: "${desc}"\npublishDate: ${TODAY}\n` +
    `tags: [${tags.map((t) => `"${t}"`).join(', ')}]\ndraft: true\nfree: true\n---\n\n`;

  const file = path.join(TUTORIAL_DIR, `${slug}.md`);
  await fs.writeFile(file, frontmatter + out.body + '\n', 'utf8');
  console.log(`[draft] 已写入 ${path.relative(process.cwd(), file)}（${out.body.length} 字）`);
}

main().catch((e) => {
  console.error('[draft] 失败：', e);
  process.exit(1);
});
