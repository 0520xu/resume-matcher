import { getDb } from '../lib/db.js';

/** GET /api/export/csv?jobId= — 导出 CSV 格式匹配结果 */
export async function csv(query) {
  const jobId = query.jobId;
  if (!jobId) {
    const err = new Error('缺少 jobId 参数');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const rows = db.prepare(
    `SELECT mr.score, mr.advantage, mr.weakness, mr.analysis_detail, r.name as resume_name, r.phone, r.email
     FROM match_results mr JOIN resumes r ON r.id = mr.resume_id
     WHERE mr.job_id = ? ORDER BY mr.score DESC`
  ).all(jobId);
  return { jobId, format: 'csv', count: rows.length, data: rows };
}

/** GET /api/export/json?jobId= — 导出 JSON 格式匹配结果 */
export async function json(query) {
  const jobId = query.jobId;
  if (!jobId) {
    const err = new Error('缺少 jobId 参数');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const rows = db.prepare(
    `SELECT mr.id, mr.score, mr.advantage, mr.weakness, mr.analysis_detail, mr.company_name, mr.created_at,
            r.id as resume_id, r.name as resume_name, r.phone, r.email,
            j.position as job_position, j.company_name as job_company_name
     FROM match_results mr JOIN resumes r ON r.id = mr.resume_id JOIN jobs j ON j.id = mr.job_id
     WHERE mr.job_id = ? ORDER BY mr.score DESC`
  ).all(jobId);
  return { jobId, format: 'json', count: rows.length, data: rows };
}

/** GET /api/export/report?jobId= — 汇总报告 */
export async function report(query) {
  const jobId = query.jobId;
  if (!jobId) {
    const err = new Error('缺少 jobId 参数');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const job = db.prepare('SELECT company_name, position FROM jobs WHERE id = ?').get(jobId);
  if (!job) {
    const err = new Error('岗位不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  const stats = db.prepare(
    `SELECT COUNT(*) as total, AVG(score) as avg_score, MAX(score) as max_score, MIN(score) as min_score FROM match_results WHERE job_id = ?`
  ).get(jobId);
  const distribution = db.prepare(
    `SELECT
       SUM(CASE WHEN score >= 90 THEN 1 ELSE 0 END) as excellent,
       SUM(CASE WHEN score >= 70 AND score < 90 THEN 1 ELSE 0 END) as good,
       SUM(CASE WHEN score >= 50 AND score < 70 THEN 1 ELSE 0 END) as fair,
       SUM(CASE WHEN score < 50 THEN 1 ELSE 0 END) as poor
     FROM match_results WHERE job_id = ?`
  ).get(jobId);
  return {
    jobId,
    company: job.company_name,
    position: job.position,
    format: 'report',
    stats: { total: stats.total, avg_score: Math.round(stats.avg_score || 0), max_score: stats.max_score, min_score: stats.min_score },
    distribution,
  };
}

/** GET /api/export/resume-optimization/:id — 导出简历优化报告为 Markdown */
export async function resumeOptimization(params) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM resume_optimizations WHERE id = ?').get(params.id);
  if (!row) {
    const err = new Error('优化报告不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }

  let suggestions = [];
  let recommendedPositions = [];
  let improvementPriority = [];
  try { suggestions = JSON.parse(row.suggestions); } catch {}
  try { recommendedPositions = JSON.parse(row.recommended_positions); } catch {}
  try { improvementPriority = JSON.parse(row.improvement_priority); } catch {}

  let md = `# 简历优化报告\n\n`;
  md += `> 生成时间：${row.created_at}\n\n`;
  if (row.target_industry) md += `> 目标方向：${row.target_industry}\n\n`;

  md += `## 优化后简历\n\n${row.optimized_text}\n\n`;

  md += `## 优化建议\n\n`;
  if (suggestions.length > 0) {
    suggestions.forEach((s, i) => { md += `${i + 1}. ${s}\n`; });
  } else { md += '无\n'; }
  md += '\n';

  md += `## 建议投递岗位\n\n`;
  if (recommendedPositions.length > 0) {
    recommendedPositions.forEach(p => { md += `- ${p}\n`; });
  } else { md += '无\n'; }
  md += '\n';

  if (row.position_reason) md += `**原因**：${row.position_reason}\n\n`;

  md += `## 改进优先级\n\n`;
  if (improvementPriority.length > 0) {
    improvementPriority.forEach((p, i) => { md += `${i + 1}. ${p}\n`; });
  } else { md += '无\n'; }

  return { format: 'markdown', content: md, fileName: `resume-optimization-${params.id.slice(0, 8)}.md` };
}

/** GET /api/export/match-analysis/:resumeId — 导出匹配分析报告为 Markdown */
export async function matchAnalysis(params, body, query) {
  const jobIdsRaw = query?.jobIds;
  if (!jobIdsRaw) {
    const err = new Error('缺少 jobIds 参数');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const jobIds = jobIdsRaw.split(',').map(s => s.trim()).filter(Boolean);
  if (jobIds.length === 0) {
    const err = new Error('jobIds 参数无效');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }

  const db = getDb();
  const jobIdsKey = JSON.stringify([...jobIds].sort());
  const row = db.prepare(
    "SELECT report, created_at FROM match_reports WHERE resume_id = ? AND json(job_ids) = ? ORDER BY created_at DESC LIMIT 1"
  ).get(params.resumeId, jobIdsKey);

  if (!row) {
    const err = new Error('匹配分析报告不存在，请先生成报告');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }

  let report;
  try { report = JSON.parse(row.report); } catch {
    const err = new Error('报告数据解析失败');
    err.code = 'ERR_44';
    throw err;
  }

  let md = `# 匹配分析报告\n\n`;
  md += `> 生成时间：${row.created_at}\n\n`;

  md += `## 整体评价\n\n${report.overall_assessment || '无'}\n\n`;

  if (report.high_match_positions?.length > 0) {
    md += `## 高适配岗位\n\n`;
    report.high_match_positions.forEach(p => {
      md += `### ${p.title}（评分：${p.score}）\n\n${p.reason || ''}\n\n`;
    });
  }

  if (report.low_match_positions?.length > 0) {
    md += `## 低适配岗位\n\n`;
    report.low_match_positions.forEach(p => {
      md += `### ${p.title}（评分：${p.score}）\n\n${p.reason || ''}\n\n`;
    });
  }

  md += `## 技能差距分析\n\n${report.skill_gap_analysis || '无'}\n\n`;
  md += `## 综合建议\n\n${report.comprehensive_advice || '无'}\n`;

  return { format: 'markdown', content: md, fileName: `match-analysis-${params.resumeId.slice(0, 8)}.md` };
}
