// 内容工厂 · 每周草稿：优先从选题库（data/topics.json）取一个还没写过的选题，
// 写成 draft:true 的教程；选题库写完了就退回从近 7 天资讯里选题。
// 草稿不会上线，由 weekly-draft workflow 开 PR 供人工审阅。
// 需要 ANTHROPIC_API_KEY；没有则直接跳过。
import { promises as fs } from 'node:fs';
import path from 'node:path';

const NEWS_DIR = path.resolve('src/content/news');
const TUTORIAL_DIR = path.resolve('src/content/tutorials');
const LOGS_DIR = path.resolve('src/content/logs');
const TOPICS_FILE = path.resolve('data/topics.json');
const MODEL = 'claude-sonnet-4-6';
const TODAY = new Date().toISOString().slice(0, 10);

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// 返回已有教程的 id 与标题，用于去重和内链。
async function readExistingTutorials() {
  const files = (await fs.readdir(TUTORIAL_DIR)).filter((f) => f.endsWith('.md'));
  const out = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(TUTORIAL_DIR, f), 'utf8');
    const m = text.match(/^title:\s*"?([^"\n]+)"?\s*$/m);
    out.push({ id: f.replace(/\.md$/, ''), title: m ? m[1].trim() : f });
  }
  return out;
}

// 选题库中第一个「还没有对应教程文件」的选题。
async function pickTopic(existing) {
  const topics = await readJson(TOPICS_FILE, []);
  const ids = new Set(existing.map((t) => t.id));
  return topics.find((t) => t.id && !ids.has(t.id)) || null;
}

async function readRecentNews(days = 7) {
  let files;
  try {
    files = (await fs.readdir(NEWS_DIR)).filter((f) => f.endsWith('.md')).sort().slice(-days);
  } catch {
    return [];
  }
  const items = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(NEWS_DIR, f), 'utf8');
    for (const m of text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g)) {
      items.push({ title: m[1].trim(), link: m[2] });
    }
  }
  const seen = new Set();
  return items
    .filter((it) => (seen.has(it.title) ? false : seen.add(it.title)))
    .slice(0, 40);
}

function parseOutput(text) {
  const fields = {};
  const rest = [];
  let bodyStarted = false;
  for (const line of text.split('\n')) {
    if (!bodyStarted) {
      const m = line.match(/^(TITLE|SLUG|DESCRIPTION|TAGS|KEYWORD):\s*(.*)$/);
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

function buildMessages(topic, news, existing) {
  const links = existing
    .map((t) => `《${t.title}》 → /tutorials/${t.id}/`)
    .slice(0, 20)
    .join('\n');

  if (topic) {
    return {
      system:
        '你是「AI 实操指南」的中文技术作者。站点读者想在自己的机器上部署本地大模型、搭建 AI Agent / 数字员工团队。' +
        '请围绕给定选题写一篇 1000~1600 字的实操向教程。' +
        '要求：1) 结构清晰（背景 → 具体步骤/命令 → 注意事项 / 踩坑）；2) 不编造具体版本号、价格或精确性能数字，不确定处写「视环境而定」；' +
        '3) 标题和摘要要自然包含目标关键词，利于搜索；4) 正文里若有相关已有教程，用 Markdown 链接自然带 1~2 处内链（只用下面给出的）；' +
        '5) 不要提及「本文由 AI 生成」；6) 不要在正文里重复输出 frontmatter。' +
        '严格按以下格式输出，不要包裹代码块：\n' +
        'TITLE: 中文标题\n' +
        'SLUG: 英文小写连字符 slug（用给定的 topic id 即可）\n' +
        'DESCRIPTION: 不超过 60 字、含关键词的一句话摘要\n' +
        'TAGS: 标签1,标签2,标签3\n' +
        'KEYWORD: 目标关键词\n' +
        '---\n' +
        '正文 Markdown',
      user:
        `今天是 ${TODAY}。\n选题标题：${topic.title}\n目标关键词：${topic.keyword}\n话题标签：${(topic.tags || []).join(', ')}\n` +
        `选题说明：${topic.brief || '（无）'}\n选题 id（用作 slug）：${topic.id}\n\n` +
        `可用的已有教程（仅供内链，量力引用）：\n${links || '无'}`,
    };
  }

  // 退回：从最近资讯里选题
  const newsList = news.map((it, i) => `${i + 1}. ${it.title} — ${it.link}`).join('\n');
  return {
    system:
      '你是「AI 实操指南」的中文技术作者。站点读者想在自己的机器上部署本地大模型、搭建 AI Agent / 数字员工团队。' +
      '请从给定新闻中挑一个最值得展开成教程的主题，写一篇 1000~1600 字的实操向文章。' +
      '要求：1) 结构清晰（背景 → 具体步骤/命令 → 注意事项）；2) 不编造版本号、价格或精确性能数字，不确定处写「视环境而定」；' +
      '3) 标题和摘要自然包含一个明确的目标关键词；4) 可自然带 1~2 处指向下面已有教程的内链；' +
      '5) 不要提及「本文由 AI 生成」；6) 不要在文中重复输出 frontmatter。' +
      '严格按以下格式输出，不要包裹代码块：\n' +
      'TITLE: 中文标题\nSLUG: 英文小写连字符 slug\nDESCRIPTION: 不超过 60 字的一句话摘要\n' +
      'TAGS: 标签1,标签2,标签3\nKEYWORD: 目标关键词\n---\n正文 Markdown',
    user:
      `今天是 ${TODAY}。\n已有教程（仅供内链）：\n${links || '无'}\n\n本周候选资讯：\n${newsList}`,
  };
}

async function callClaude(key, messages, maxTokens = 4500) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      system: messages.system,
      messages: [{ role: 'user', content: messages.user }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Claude HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const data = await res.json();
  return (data.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

async function writeLog(title, text) {
  try {
    await fs.mkdir(LOGS_DIR, { recursive: true });
    const file = path.join(LOGS_DIR, `${TODAY}-content.md`);
    const fm = `---\ndate: ${TODAY}\ntitle: ${JSON.stringify(title)}\n---\n\n`;
    await fs.writeFile(file, fm + text + '\n', 'utf8');
  } catch (e) {
    console.warn(`[log] 写入失败：${e.message}`);
  }
}

function slugify(s) {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

async function main() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    console.log('[draft] 未配置 ANTHROPIC_API_KEY，跳过。');
    return;
  }

  const existing = await readExistingTutorials();
  const topic = await pickTopic(existing);
  const news = topic ? [] : await readRecentNews(7);

  if (!topic && news.length === 0) {
    console.log('[draft] 选题库已写完、近 7 天也无资讯可选题，跳过。请补充 data/topics.json。');
    return;
  }

  const messages = buildMessages(topic, news, existing);
  const text = await callClaude(key, messages);
  const out = parseOutput(text);

  if (!out.TITLE || !out.body) {
    console.error('[draft] 模型输出缺少 TITLE 或正文，放弃写入。');
    console.error(text.slice(0, 500));
    process.exit(1);
  }

  const existingIds = new Set(existing.map((t) => t.id));
  let slug = slugify(out.SLUG) || (topic ? topic.id : `ai-draft-${TODAY}`);
  if (existingIds.has(slug)) slug = `${slug}-${TODAY}`;

  const tags = (out.TAGS || (topic?.tags || []).join(','))
    .split(/[,，]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const keyword = (out.KEYWORD || topic?.keyword || '').replace(/"/g, '').trim();
  const desc = (out.DESCRIPTION || '').replace(/"/g, '');
  const title = out.TITLE.replace(/"/g, '');

  const frontmatter =
    `---\ntitle: "${title}"\ndescription: "${desc}"\npublishDate: ${TODAY}\n` +
    `tags: [${tags.map((t) => `"${t}"`).join(', ')}]\n` +
    (keyword ? `keyword: "${keyword}"\n` : '') +
    `draft: true\nfree: true\n---\n\n`;

  const file = path.join(TUTORIAL_DIR, `${slug}.md`);
  await fs.writeFile(file, frontmatter + out.body + '\n', 'utf8');
  console.log(`[draft] 已写入 ${path.relative(process.cwd(), file)}（${out.body.length} 字）`);

  await writeLog(
    '教程草稿已生成',
    `本周从选题库选用《${topic?.title || '资讯选题'}》，目标关键词「${keyword || '未定'}」，` +
      `生成约 ${out.body.length} 字的教程草稿《${title}》（draft，待人工审核后发布）。`
  );
}

main().catch((e) => {
  console.error('[draft] 失败：', e);
  process.exit(1);
});
