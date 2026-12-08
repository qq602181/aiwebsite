// 内容工厂 · 多平台分发：把「已发布（draft:false）」的教程改写成
// 公众号 / 小红书 / X thread / 知识星球 四份草稿，落到 distribution/<slug>/。
// 这些是供你手动复制到各平台发布的稿子，不进入站点构建。
// 已分发过的 slug 记在 data/distributed.json，避免重复花钱。
// 需要 ANTHROPIC_API_KEY；没有则直接跳过。
import { promises as fs } from 'node:fs';
import path from 'node:path';

const TUTORIAL_DIR = path.resolve('src/content/tutorials');
const DIST_DIR = path.resolve('distribution');
const LOGS_DIR = path.resolve('src/content/logs');
const DIST_STATE = path.resolve('data/distributed.json');
const MODEL = 'claude-sonnet-4-6';
const TODAY = new Date().toISOString().slice(0, 10);

const PLATFORMS = [
  { key: 'wechat', label: '公众号' },
  { key: 'xiaohongshu', label: '小红书' },
  { key: 'xthread', label: 'X' },
  { key: 'zhishixingqiu', label: '知识星球' },
];

function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { title: '', description: '', draft: false, body: text };
  const fm = m[1];
  const pick = (k) => {
    const mm = fm.match(new RegExp(`^${k}:\\s*"?([^"\\n]+)"?\\s*$`, 'm'));
    return mm ? mm[1].trim() : '';
  };
  const draftM = fm.match(/^draft:\s*(true|false)\s*$/m);
  return {
    title: pick('title'),
    description: pick('description'),
    draft: draftM ? draftM[1] === 'true' : false,
    body: m[2],
  };
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function readPublishedTutorials() {
  const files = (await fs.readdir(TUTORIAL_DIR)).filter((f) => f.endsWith('.md'));
  const out = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(TUTORIAL_DIR, f), 'utf8');
    const fm = parseFrontmatter(text);
    if (fm.draft) continue;
    out.push({ id: f.replace(/\.md$/, ''), ...fm });
  }
  return out;
}

function buildMessages(article) {
  const system =
    '你是「AI 实操指南」的内容运营，帮作者把一篇教程改写成各平台的发布稿。' +
    '只基于原文改写，不新增事实、版本号或性能数字。保持中文，语气专业可信。' +
    '严格用如下分隔线把四种版本分开输出，每个平台标题行必须是 === 平台名 ===：\n' +
    '=== 公众号 ===\n（带小标题、开头钩子、结尾引导关注的 Markdown 正文，800~1200 字）\n' +
    '=== 小红书 ===\n（口语、分点、适量 emoji、结尾话题标签 #xxx，300~500 字）\n' +
    '=== X ===\n（5~8 条编号 thread，每条一句话、带钩子，中文）\n' +
    '=== 知识星球 ===\n（更像社群里的经验分享+提问引导，300~500 字）';
  const user =
    `原文标题：${article.title}\n原文摘要：${article.description}\n\n原文正文：\n${article.body}`;
  return { system, user };
}

function parsePlatforms(text) {
  const parts = {};
  const re = /^===\s*(.+?)\s*===\s*$/gm;
  const matches = [...text.matchAll(re)];
  for (let i = 0; i < matches.length; i++) {
    const label = matches[i][1].trim();
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    parts[label] = text.slice(start, end).trim();
  }
  return parts;
}

async function callClaude(key, messages) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4000,
      system: messages.system,
      messages: [{ role: 'user', content: messages.user }],
    }),
  });
  if (!res.ok) throw new Error(`Claude HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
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
    const file = path.join(LOGS_DIR, `${TODAY}-distribute.md`);
    const fm = `---\ndate: ${TODAY}\ntitle: ${JSON.stringify(title)}\n---\n\n`;
    await fs.writeFile(file, fm + text + '\n', 'utf8');
  } catch (e) {
    console.warn(`[log] 写入失败：${e.message}`);
  }
}

async function main() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    console.log('[distribute] 未配置 ANTHROPIC_API_KEY，跳过。');
    return;
  }

  const state = await readJson(DIST_STATE, { distributed: [] });
  const done = new Set(state.distributed || []);
  const published = await readPublishedTutorials();
  const todo = published.filter((a) => !done.has(a.id));

  if (todo.length === 0) {
    console.log('[distribute] 没有需要分发的新发布教程，跳过。');
    return;
  }

  const madeArticles = [];
  for (const article of todo) {
    try {
      const text = await callClaude(key, buildMessages(article));
      const parts = parsePlatforms(text);
      const dir = path.join(DIST_DIR, article.id);
      await fs.mkdir(dir, { recursive: true });

      let wrote = 0;
      for (const p of PLATFORMS) {
        const body = parts[p.label];
        if (!body) continue;
        await fs.writeFile(path.join(dir, `${p.key}.md`), body + '\n', 'utf8');
        wrote++;
      }
      if (wrote === 0) {
        console.warn(`[distribute] ${article.id} 解析不出平台段落，跳过。`);
        continue;
      }

      done.add(article.id);
      state.distributed = [...done];
      madeArticles.push({ id: article.id, title: article.title, wrote });
      console.log(`[distribute] ${article.id} → ${wrote} 份平台草稿`);
    } catch (e) {
      console.warn(`[distribute] ${article.id} 失败：${e.message}`);
    }
  }

  if (madeArticles.length === 0) {
    console.log('[distribute] 本轮没有成功产出。');
    return;
  }

  await fs.writeFile(DIST_STATE, JSON.stringify({ distributed: state.distributed }, null, 2) + '\n', 'utf8');

  const names = madeArticles.map((a) => `《${a.title}》`).join('、');
  await writeLog(
    '多平台分发已生成',
    `为 ${names} 生成了公众号 / 小红书 / X thread / 知识星球四份改写草稿，放在 ` +
      `\`distribution/<slug>/\`，手动复制到对应平台发布即可。`
  );
  console.log(`[distribute] 完成 ${madeArticles.length} 篇`);
}

main().catch((e) => {
  console.error('[distribute] 失败：', e);
  process.exit(1);
});
