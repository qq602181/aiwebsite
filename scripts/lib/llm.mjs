// 统一的大模型调用层：优先 DeepSeek，其次 Claude。
// - 设了 DEEPSEEK_API_KEY 就走 DeepSeek（OpenAI 兼容，国内直连、便宜）
// - 否则设了 ANTHROPIC_API_KEY 就走 Claude
// - 都没有则 complete() 返回 null，调用方据此优雅跳过
// 可用 LLM_PROVIDER=deepseek|claude 强制指定后端。

export function getProvider() {
  const forced = (process.env.LLM_PROVIDER || '').toLowerCase();
  const hasDS = !!process.env.DEEPSEEK_API_KEY;
  const hasAN = !!process.env.ANTHROPIC_API_KEY;
  if (forced === 'deepseek') return hasDS ? 'deepseek' : null;
  if (forced === 'claude' || forced === 'anthropic') return hasAN ? 'anthropic' : null;
  if (hasDS) return 'deepseek';
  if (hasAN) return 'anthropic';
  return null;
}

export function providerLabel() {
  const p = getProvider();
  return p === 'deepseek' ? 'DeepSeek' : p === 'anthropic' ? 'Claude' : '大模型';
}

async function callDeepseek(system, user, maxTokens) {
  const key = process.env.DEEPSEEK_API_KEY;
  const base = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      stream: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return (data.choices?.[0]?.message?.content || '').trim();
}

async function callAnthropic(system, user, maxTokens) {
  const key = process.env.ANTHROPIC_API_KEY;
  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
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

// 返回模型生成的文本；没有任何可用后端时返回 null。
export async function complete({ system, user, maxTokens = 4000 }) {
  const provider = getProvider();
  if (!provider) return null;
  return provider === 'deepseek'
    ? callDeepseek(system, user, maxTokens)
    : callAnthropic(system, user, maxTokens);
}
