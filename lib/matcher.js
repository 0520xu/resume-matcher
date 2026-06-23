import { getDb } from './db.js';
import { chat } from './llm.js';
import { randomUUID } from 'crypto';

const MATCH_PROMPT = `你是一个简历与岗位匹配分析助手。请根据以下简历信息和岗位描述，
分析匹配程度，以 JSON 格式返回，不要加多余的解释文字。

返回字段：
- score: 匹配分数（整数，0-100，必需）
- advantage: 候选人优势（字符串，1000 字以内）。请用序号列表逐项列出，每项独立一行，格式示例：
  （1）有3年后端开发经验，技术栈匹配
  （2）熟悉分布式系统设计
  （3）具备团队管理能力
- weakness: 候选人不足（字符串，1000 字以内）。请用序号列表逐项列出，每项独立一行，格式示例：
  （1）缺少测试自动化经验
  （2）行业知识积累不足
- analysis_detail: 详细分析（字符串，500 字以内）。请严格按以下格式输出，不要用顿号或逗号拼接：

  1.主要匹配点
  （1）逐项列出匹配项
  （2）每项独立一行
  2.扣分项:
  （1）写明扣分原因和分值
  （2）每项独立一行
  3.综合评估:一句话总结

评分参考：
- 90-100 高度匹配，优先面试
- 70-89  良好匹配，推荐面试
- 50-69  部分匹配，酌情考虑
- 30-49  较低匹配，暂不推荐
- 0-29   不匹配，淘汰

返回格式示例：
{"score":85,"advantage":"...","weakness":"...","analysis_detail":"..."}

<RESUME_START>
__RESUME_JSON__
<RESUME_END>

<JOB_START>
__JOB_TEXT__
<JOB_END>

如果岗位信息为空，返回：
{"error":"无法识别为有效岗位","reason":"具体原因"}`;

export function buildPrompt(parsedJson, rawText) {
  return MATCH_PROMPT
    .replace('__RESUME_JSON__', parsedJson)
    .replace('__JOB_TEXT__', rawText);
}

export async function run(resumeId, jobId) {
  const db = getDb();

  // 加载简历 parsed_json
  const resume = db.prepare('SELECT * FROM resumes WHERE id = ?').get(resumeId);
  if (!resume) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    throw err;
  }
  if (resume.status !== 'parsed') {
    const err = new Error('简历未解析');
    err.code = 'ERR_38';
    throw err;
  }

  // 加载岗位 raw_text
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
  if (!job) {
    const err = new Error('岗位不存在');
    err.code = 'ERR_03';
    throw err;
  }

  const prompt = buildPrompt(resume.parsed_json, job.raw_text);

  // 调用 AI
  const llmResult = await chat([{ role: 'user', content: prompt }], { timeout: 45000 });

  // 解析 JSON
  let parsed;
  try {
    parsed = JSON.parse(llmResult.content);
  } catch {
    const err = new Error('AI 返回 JSON 解析失败');
    err.code = 'ERR_44';
    throw err;
  }

  // 岗位无效
  if (parsed.error) {
    const err = new Error(parsed.reason || '岗位信息无法识别');
    err.code = 'ERR_02';
    throw err;
  }

  // score 校验
  const score = parsed.score;
  if (typeof score !== 'number' || score < 0 || score > 100 || !Number.isInteger(score)) {
    const err = new Error('AI 返回分数无效');
    err.code = 'ERR_44';
    throw err;
  }

  const advantage = (parsed.advantage || '').slice(0, 1000);
  const weakness = (parsed.weakness || '').slice(0, 1000);
  const analysisDetail = (parsed.analysis_detail || '').slice(0, 500);

  // 写入 match_results
  const id = randomUUID();
  db.prepare(`
    INSERT INTO match_results (id, resume_id, job_id, score, advantage, weakness, analysis_detail)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, resumeId, jobId, score, advantage, weakness, analysisDetail);

  return {
    id,
    score,
    advantage,
    weakness,
    analysisDetail,
    resumeId,
    jobId,
    llmTokens: { input: llmResult.inputTokens, output: llmResult.outputTokens },
  };
}
