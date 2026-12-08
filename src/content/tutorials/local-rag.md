---
title: "用 Ollama + 本地向量库搭一个离线 RAG 问答：本地 RAG 知识库实操指南"
description: "全程离线跑通本地 RAG 知识库：Ollama 部署模型、embedding 选型、文档切分、向量检索与问答拼装，附踩坑清单。"
publishDate: 2026-12-08
tags: ["本地部署", "RAG", "Ollama"]
keyword: "本地 RAG 知识库"
draft: false
free: true
---

## 为什么要在本地搭 RAG

把公司文档、产品手册、个人笔记丢给大模型直接提问，模型要么说不知道，要么一本正经地编。RAG（检索增强生成）的思路很朴素：先从你的资料里检索出最相关的几段文字，再连同问题一起交给模型，让它基于给定材料回答。

放到本地做，好处是资料不出内网、不受网络波动影响、可以反复调试检索策略。代价是你要自己把「嵌入 → 切分 → 存储 → 检索 → 拼装」这条链路搭起来。本文按顺序走一遍，最后给一份踩坑清单。

如果你还没有在本机跑通过 Ollama，建议先看[用 Ollama 一晚上跑通本地大模型（含显存测算）](/tutorials/local-llm-ollama/)，把模型跑通再回来接检索。

## 第一步：准备模型，对话与嵌入分开选

RAG 需要两类模型：一个是生成答案的对话模型，一个是把文本转成向量的 embedding 模型。两者职责不同，不要用对话模型兼职做嵌入。

```bash
# 对话模型：按显存挑参数量，7B~14B 量化版在消费级显卡上通常能跑
ollama pull qwen2.5:7b

# 嵌入模型：体积小、速度快，专门产出向量
ollama pull nomic-embed-text
```

embedding 模型怎么选？几个判断维度：

- **语言匹配**：中文资料优先选在中英文语料上都训练过的模型，纯英文模型对中文语义的区分度会掉。
- **维度**：维度高不一定更好，检索质量更多取决于训练数据与你的领域是否接近。视环境而定，先用一个通用模型跑通，效果不满意再换。
- **上下文长度**：嵌入模型能吃的长度远小于对话模型，超长文档必须先切分，不能整篇塞进去。

实践中建议先用一个模型把整条链路跑通，记录 20 条真实问题的检索命中情况，再决定要不要换。换模型意味着整个库要重新嵌入，所以别一上来就纠结选型。

## 第二步：文档切分，决定成败的一步

切分策略直接决定检索质量。切太碎，语义被打散，检索出来的片段没有上下文；切太大，一段里混着多个主题，向量被「平均」掉，命中率下降。

一个可用的起点：

1. 先按文档结构切（标题、章节、段落），保留原始层级信息。
2. 段落仍超长时，再按句子滑窗切，相邻块之间留一小段重叠，避免答案被切断在边界。
3. 每个块前面拼上来源与标题，比如「文档：部署手册 / 章节：网络配置」，这样检索片段自带出处，模型回答时也更清楚上下文。

下面是最小可跑的切分与入库脚本，纯本地、无第三方服务：

```python
import ollama, sqlite3, numpy as np

def embed(text):
    r = ollama.embeddings(model="nomic-embed-text", prompt=text)
    return np.array(r["embedding"], dtype=np.float32)

def split(text, size=500, overlap=80):
    chunks, i = [], 0
    while i < len(text):
        chunks.append(text[i:i+size])
        i += size - overlap
    return [c for c in chunks if c.strip()]

db = sqlite3.connect("kb.db")
db.execute("CREATE TABLE IF NOT EXISTS chunks(id INTEGER PRIMARY KEY, src TEXT, text TEXT, vec BLOB)")

for path in ["docs/deploy.md", "docs/network.md"]:
    text = open(path, encoding="utf-8").read()
    for c in split(text):
        db.execute("INSERT INTO chunks(src,text,vec) VALUES(?,?,?)",
                   (path, c, embed(c).tobytes()))
db.commit()
```

用 SQLite 存向量是最省事的本地方案：单文件、零运维、够几万条块用。数据量再大再考虑专用向量库。注意向量以二进制存，读出来要 `np.frombuffer` 还原，并确保维度一致。

## 第三步：检索，把最相关的几段捞出来

查询时同样走一次 embedding，然后算余弦相似度，取 top-k：

```python
def search(q, k=4):
    qv = embed(q)
    rows = db.execute("SELECT src,text,vec FROM chunks").fetchall()
    scored = []
    for src, text, blob in rows:
        v = np.frombuffer(blob, dtype=np.float32)
        score = float(qv @ v / (np.linalg.norm(qv) * np.linalg.norm(v) + 1e-8))
        scored.append((score, src, text))
    scored.sort(reverse=True)
    return scored[:k]
```

纯 Python 全表扫描在几千到几万块数据上完全可接受，启动慢一点但逻辑透明。想提速可换支持向量扩展的本地库，但对个人知识库通常没必要。

检索环节有两个常见调参点：**k 取值**（3~5 起步，太少漏信息，太多引入噪声并挤占上下文）和**相似度阈值**（低于阈值的结果宁可不用，直接让模型说「资料中未提及」）。

## 第四步：拼 prompt，交给本地模型回答

把检索结果按编号拼进 prompt，明确要求「只依据材料回答，材料不足就直说」：

```python
def ask(q):
    hits = search(q)
    ctx = "\n\n".join(f"[{i+1}] 来源：{s}\n{t}" for i, (_, s, t) in enumerate(hits))
    prompt = f"""仅根据下面资料回答问题；资料不足时回答「资料中未提及」。
资料：
{ctx}

问题：{q}"""
    return ollama.chat(model="qwen2.5:7b",
                       messages=[{"role": "user", "content": prompt}])["message"]["content"]

print(ask("内网代理该怎么配？"))
```

要求模型标注引用编号，便于你回查是哪段材料支撑了结论，也方便定位检索错误。

## 注意事项与踩坑

**切分比模型更重要。** 回答不准时，先打印检索到的片段看有没有命中正确答案，八成问题出在这。

**嵌入和查询必须用同一个模型。** 换 embedding 模型后旧向量全部作废，必须整库重建，脚本里最好留一个重建命令。

**块大小与模型上下文要对齐。** 拼进去的 top-k 块加起来别超过模型上下文窗口，超了会被截断，而且截掉的往往正好是后半段材料。

**离线要验证干净。** 拔掉网线跑一遍完整流程，确认没有隐式的远程调用；某些库首次运行会尝试下载模型或分词表。

**别急着上框架。** 先用几十行脚本跑通，观察检索命中情况和延迟，再决定是否引入编排框架。如果你后面想让多个角色分工处理不同文档集，可以延伸看[从 0 搭一支数字员工小队：分工与协作编排](/tutorials/digital-employees-multi-agent/)，把 RAG 检索当成其中一个数字员工的能力。

**性能数字视环境而定。** 检索延迟、生成速度取决于你的显卡、内存和块数量，别照搬别人的数值做预期，以自己的实测为准。

跑通这条链路后，最有价值的迭代是建一个小型评测集：准备二三十条真实问题和对应标准答案，每次改动切分或检索参数后重跑一遍，用命中率判断改动是否真的有效。这比凭感觉调参靠谱得多。
