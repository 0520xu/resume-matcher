import { getDb } from './db.js';
import { chat } from './llm.js';
import { charge } from './billing.js';

const AI_TIMEOUT = 45000;

const PARSE_PROMPT = `你是一个简历信息提取助手。请从以下简历文本中提取信息，
以 JSON 格式返回，不要加多余的解释文字。

必需字段：
- name: 姓名（字符串，找不到返回 null）
- phone: 电话（字符串，找不到返回 null）
- email: 邮箱（字符串，找不到返回 null）
- summary: 个人总结 / 求职意向（字符串，200 字以内，找不到返回 "")
- skills: 技能列表（字符串数组，每项一个技能，找不到返回 [])
- experience: 工作经历（字符串数组，每段经历一条，找不到返回 [])
- education: 教育背景（字符串，学校 + 专业 + 学历，找不到返回 "")

返回格式示例：
{"name":"张三","phone":"13800138000","email":"zhang@example.com",
 "summary":"3 年后端开发经验","skills":["Java","Spring","MySQL"],
 "experience":["2020-2023 XX公司 Java后端工程师"],
 "education":"XX大学 计算机科学 本科"}

如果文本不是简历或内容为空，返回：
{"error":"无法识别为有效简历","reason":"具体原因"}

<RESUME_TEXT_START>
${'__RAW_TEXT__'}
<RESUME_TEXT_END>`;

export async function parseResume(rawText) {
  const prompt = PARSE_PROMPT.replace('__RAW_TEXT__', rawText);

  // 捕获所有 chat 调用异常（包括 Key 未配置、crypto 错误等），返回失败而非抛异常
  let llmResult;
  try {
    llmResult = await chat([{ role: 'user', content: prompt }], { timeout: AI_TIMEOUT });
  } catch (err) {
    return { success: false, error: `AI 调用失败: ${err.message}` };
  }

  // 计费；捕获计费异常防止 status 卡在 parsing
  let billingResult;
  try {
    billingResult = charge(llmResult.inputTokens, llmResult.outputTokens);
  } catch (err) {
    return { success: false, error: `计费失败: ${err.message}` };
  }
  if (billingResult.frozen) {
    return { success: false, error: `余额或额度不足: ${billingResult.reason}` };
  }

  let parsed;
  try {
    // 尝试直接解析；失败后尝试提取 JSON 代码块
    let jsonStr = llmResult.content.trim();
    if (jsonStr.startsWith('```')) {
      jsonStr = jsonStr.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
    }
    parsed = JSON.parse(jsonStr);
  } catch {
    return { success: false, error: 'AI 返回 JSON 解析失败' };
  }

  // 简历无效
  if (parsed.error) {
    return { success: false, error: parsed.reason || '无法识别为有效简历' };
  }

  return {
    success: true,
    data: {
      name: parsed.name || null,
      phone: parsed.phone || null,
      email: parsed.email || null,
      summary: parsed.summary || '',
      skills: JSON.stringify(parsed.skills || []),
      experience: JSON.stringify(parsed.experience || []),
      education: parsed.education || '',
    },
    llmTokens: { input: llmResult.inputTokens, output: llmResult.outputTokens },
  };
}

/** 更新数据库中的解析结果 */
export function saveParseResult(resumeId, parseResult) {
  const db = getDb();
  if (parseResult.success) {
    const d = parseResult.data;
    db.prepare(
      `UPDATE resumes SET status = 'parsed', parsed_json = ?, name = ?, phone = ?, email = ?, summary = ?, skills = ?, experience = ?, education = ?, updated_at = datetime('now','localtime') WHERE id = ?`
    ).run(JSON.stringify(d), d.name, d.phone, d.email, d.summary, d.skills, d.experience, d.education, resumeId);
  } else {
    db.prepare(
      "UPDATE resumes SET status = 'failed', error_message = ?, updated_at = datetime('now','localtime') WHERE id = ?"
    ).run(parseResult.error, resumeId);
  }
}
