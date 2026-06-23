import { getDb } from './db.js';
import { chat } from './llm.js';
import { charge } from './billing.js';
import { randomUUID } from 'crypto';

const AI_TIMEOUT = 45000;

// 构建匹配分析报告的 Prompt
function buildMatchPrompt(resumeInfo, matchList) {
  return `你是一个专业的简历匹配分析顾问。请根据以下简历信息和各岗位的匹配评分结果，
生成一份综合匹配分析报告，以 JSON 格式返回，不要加多余的解释文字。

简历信息：
${resumeInfo}

岗位匹配结果：
${JSON.stringify(matchList, null, 2)}

返回字段：
- overall_assessment: 整体评价（字符串，对简历与所有岗位的整体匹配情况进行综合评述，300 字以内）
- high_match_positions: 高适配岗位列表（数组，排前三的岗位，每项包含 jobId / title / score / reason）
- low_match_positions: 低适配岗位列表（数组，排后三的岗位，每项包含 jobId / title / score / reason）
- skill_gap_analysis: 技能差距分析（字符串，简历技能与岗位要求的匹配/缺失情况，300 字以内）
- comprehensive_advice: 综合建议（字符串，基于匹配结果给出的求职策略建议，300 字以内）

注意：如果少于 3 个岗位，high_match_positions 和 low_match_positions 按实际数量返回。
同一个岗位不能同时出现在 high_match_positions 和 low_match_positions 中。
如果只有一个岗位，按以下规则判断：score >= 50 放入 high_match_positions，score < 50 放入 low_match_positions。
如果岗位信息中没有提供 title，用 "岗位-{序号}" 代替。

返回格式示例：
{"overall_assessment":"...","high_match_positions":[{"jobId":"xxx","title":"岗位A","score":85,"reason":"..."}],"low_match_positions":[{"jobId":"yyy","title":"岗位B","score":35,"reason":"..."}],"skill_gap_analysis":"...","comprehensive_advice":"..."}`;
}

// 构建简历优化 Prompt
function buildOptimizePrompt(rawText, parsedJson, targetIndustry) {
  const industryHint = targetIndustry ? `\n目标行业/岗位方向：${targetIndustry}` : '';
  return `你是一个专业的简历优化顾问。请根据以下简历原文和解析结果${industryHint}，
对简历进行优化，以 JSON 格式返回，不要加多余的解释文字。

简历原文：
${rawText}

简历解析结果：
${parsedJson}

返回字段：
- optimized_text: 优化后的简历完整文本（字符串，完整呈现优化后的简历）
- suggestions: 优化建议列表（字符串数组，每条一个具体的优化建议）
- recommended_positions: 建议投递的岗位方向（字符串数组）
- position_reason: 为什么建议投递这些岗位（字符串，200 字以内）
- improvement_priority: 改进优先级（字符串数组，如 ["补充项目量化成果","突出技术深度"]）

返回格式示例：
{"optimized_text":"...","suggestions":["建议1","建议2"],"recommended_positions":["岗位A","岗位B"],"position_reason":"...","improvement_priority":["事项1","事项2"]}`;
}

/** 生成一份简历与多个岗位的匹配分析报告 */
export async function generateMatchReport(resumeId, jobIds) {
  const db = getDb();

  // 加载简历基本信息
  const resume = db.prepare('SELECT id, name, parsed_json, status FROM resumes WHERE id = ?').get(resumeId);
  if (!resume) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    throw err;
  }
  if (resume.status !== 'parsed') {
    const err = new Error('简历尚未解析完成');
    err.code = 'ERR_38';
    throw err;
  }

  // 加载匹配结果
  const placeholders = jobIds.map(() => '?').join(',');
  const matches = db.prepare(
    `SELECT mr.job_id, mr.score, mr.advantage, mr.weakness, mr.analysis_detail,
            j.company_name, j.position
     FROM match_results mr
     LEFT JOIN jobs j ON j.id = mr.job_id
     WHERE mr.resume_id = ? AND mr.job_id IN (${placeholders})`
  ).all(resumeId, ...jobIds);

  if (matches.length === 0) {
    const err = new Error('所选岗位尚无匹配结果，请先运行匹配');
    err.code = 'ERR_04';
    err.httpStatus = 409;
    throw err;
  }

  const resumeInfo = `姓名：${resume.name || '未填写'}\n解析结果：${resume.parsed_json || '{}'}`;
  const matchList = matches.map(m => ({
    jobId: m.job_id,
    title: m.position || m.company_name || '未知岗位',
    score: m.score,
    advantage: m.advantage,
    weakness: m.weakness,
    analysis: m.analysis_detail,
  }));

  const prompt = buildMatchPrompt(resumeInfo, matchList);
  const llmResult = await chat([{ role: 'user', content: prompt }], { timeout: AI_TIMEOUT });

  // 计费
  const billingResult = charge(llmResult.inputTokens, llmResult.outputTokens);
  if (billingResult.frozen) {
    const err = new Error(`报告生成异常: ${billingResult.reason}`);
    err.code = 'ERR_14';
    err.httpStatus = 402;
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(llmResult.content);
  } catch {
    const err = new Error('AI 返回 JSON 解析失败');
    err.code = 'ERR_44';
    throw err;
  }

  // 后处理：同一岗位不能同时出现在高/低适配两个列表
  const highJobIds = new Set((parsed.high_match_positions || []).map(p => p.jobId));
  parsed.low_match_positions = (parsed.low_match_positions || []).filter(p => !highJobIds.has(p.jobId));

  // 存入 match_reports 表
  const reportId = randomUUID();
  const report = {
    id: reportId,
    resume_id: resumeId,
    job_ids: jobIds,
    overall_assessment: parsed.overall_assessment || '',
    high_match_positions: parsed.high_match_positions || [],
    low_match_positions: parsed.low_match_positions || [],
    skill_gap_analysis: parsed.skill_gap_analysis || '',
    comprehensive_advice: parsed.comprehensive_advice || '',
    llmTokens: { input: llmResult.inputTokens, output: llmResult.outputTokens },
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
  };
  db.prepare(
    'INSERT INTO match_reports (id, resume_id, job_ids, report) VALUES (?, ?, ?, ?)'
  ).run(reportId, resumeId, JSON.stringify([...jobIds].sort()), JSON.stringify(report));

  return report;
}

/** 对已解析的简历进行优化分析，返回优化建议和求职方向 */
export async function generateResumeOptimization(resumeId, targetIndustry) {
  const db = getDb();

  const resume = db.prepare('SELECT id, raw_text, parsed_json, status FROM resumes WHERE id = ?').get(resumeId);
  if (!resume) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    throw err;
  }
  if (resume.status !== 'parsed') {
    const err = new Error('简历尚未解析完成');
    err.code = 'ERR_38';
    throw err;
  }

  const prompt = buildOptimizePrompt(resume.raw_text, resume.parsed_json || '{}', targetIndustry);
  const llmResult = await chat([{ role: 'user', content: prompt }], { timeout: AI_TIMEOUT });

  // 计费
  const billingResult = charge(llmResult.inputTokens, llmResult.outputTokens);
  if (billingResult.frozen) {
    const err = new Error(`报告生成异常: ${billingResult.reason}`);
    err.code = 'ERR_14';
    err.httpStatus = 402;
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(llmResult.content);
  } catch {
    const err = new Error('AI 返回 JSON 解析失败');
    err.code = 'ERR_44';
    throw err;
  }

  // 存入 resume_optimizations 表
  const id = randomUUID();
  db.prepare(
    `INSERT INTO resume_optimizations
     (id, resume_id, optimized_text, suggestions, recommended_positions, position_reason, improvement_priority, target_industry)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    resumeId,
    parsed.optimized_text || '',
    JSON.stringify(parsed.suggestions || []),
    JSON.stringify(parsed.recommended_positions || []),
    parsed.position_reason || '',
    JSON.stringify(parsed.improvement_priority || []),
    targetIndustry || null,
  );

  return {
    id,
    resume_id: resumeId,
    optimized_text: parsed.optimized_text || '',
    suggestions: parsed.suggestions || [],
    recommended_positions: parsed.recommended_positions || [],
    position_reason: parsed.position_reason || '',
    improvement_priority: parsed.improvement_priority || [],
    target_industry: targetIndustry || null,
    llmTokens: { input: llmResult.inputTokens, output: llmResult.outputTokens },
    created_at: db.prepare('SELECT created_at FROM resume_optimizations WHERE id = ?').get(id).created_at,
  };
}
