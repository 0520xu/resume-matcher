import { getDb } from '../lib/db.js';
import { generateMatchReport } from '../lib/report-generator.js';
import { errorLog } from '../lib/logger.js';
import * as queue from '../lib/queue-engine.js';

/** GET /api/results — 匹配结果列表 */
export async function list(query) {
  const db = getDb();
  const page = Math.max(1, parseInt(query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit) || 20));
  const offset = (page - 1) * limit;
  const resumeId = query.resume_id;
  const jobId = query.job_id;
  let where = '1=1';
  const params = [];
  if (resumeId) { where += ' AND mr.resume_id = ?'; params.push(resumeId); }
  if (jobId) { where += ' AND mr.job_id = ?'; params.push(jobId); }
  const sortBy = query.sort_by === 'score' ? 'mr.score' : 'mr.created_at';
  const sortOrder = query.sort_order === 'asc' ? 'ASC' : 'DESC';
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM match_results mr WHERE ${where}`).get(...params).cnt;
  const items = db.prepare(
    `SELECT mr.id, mr.resume_id, mr.job_id, mr.score, mr.advantage, mr.weakness, mr.analysis_detail, mr.company_name, mr.company_search_status, mr.created_at, r.name as resume_name, j.position as job_position, j.company_name as job_company_name FROM match_results mr LEFT JOIN resumes r ON r.id = mr.resume_id LEFT JOIN jobs j ON j.id = mr.job_id WHERE ${where} ORDER BY ${sortBy} ${sortOrder} LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);
  return { items, total, page, limit, total_pages: Math.ceil(total / limit) };
}

/** GET /api/results/:id — 结果详情 */
export async function get(id) {
  const db = getDb();
  const row = db.prepare(
    `SELECT mr.*, r.name as resume_name, j.position as job_position, j.company_name as job_company_name FROM match_results mr LEFT JOIN resumes r ON r.id = mr.resume_id LEFT JOIN jobs j ON j.id = mr.job_id WHERE mr.id = ?`
  ).get(id);
  if (!row) {
    const err = new Error('匹配结果不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  return row;
}

/** DELETE /api/results/:id — 删除结果 */
export async function remove(id) {
  const db = getDb();
  const row = db.prepare('SELECT id FROM match_results WHERE id = ?').get(id);
  if (!row) {
    const err = new Error('匹配结果不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  db.prepare('DELETE FROM match_results WHERE id = ?').run(id);
  return { id };
}

/** POST /api/results/match-report/:resumeId — 生成/获取匹配分析报告 */
export async function generateReport(resumeId, body) {
  const jobIds = body?.jobIds;
  if (!Array.isArray(jobIds) || jobIds.length === 0) {
    const err = new Error('缺少 jobIds 参数，需传入岗位 ID 数组');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }

  const db = getDb();
  const resume = db.prepare('SELECT id, status FROM resumes WHERE id = ?').get(resumeId);
  if (!resume) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  if (resume.status !== 'parsed') {
    const err = new Error('简历尚未解析完成，请等待解析完成后再生成报告');
    err.code = 'ERR_38';
    err.httpStatus = 409;
    throw err;
  }

  // 1. 检查 match_reports 中是否已有相同 jobIds 的报告
  const jobIdsKey = JSON.stringify([...jobIds].sort());
  const existing = db.prepare(
    "SELECT report FROM match_reports WHERE resume_id = ? AND json(job_ids) = ? ORDER BY created_at DESC LIMIT 1"
  ).get(resumeId, jobIdsKey);
  if (existing) {
    try { return JSON.parse(existing.report); } catch {}
  }

  // 2. 检查哪些岗位已有匹配结果
  const placeholders = jobIds.map(() => '?').join(',');
  const matchedJobIds = db.prepare(
    `SELECT DISTINCT job_id FROM match_results WHERE resume_id = ? AND job_id IN (${placeholders})`
  ).all(resumeId, ...jobIds).map(r => r.job_id);

  const unmatchedJobIds = jobIds.filter(id => !matchedJobIds.includes(id));

  // 已有匹配结果的 job 不足 → 需要新建队列任务
  if (unmatchedJobIds.length > 0) {
    const taskResults = [];
    for (const jobId of unmatchedJobIds) {
      try {
        taskResults.push(queue.addTask(jobId, resumeId));
      } catch (e) {
        // ERR_05 = 任务已存在 → 直接复用旧任务，不报错
        if (e.code === 'ERR_05') {
          const existing = db.prepare(
            "SELECT id FROM queue_tasks WHERE job_id = ? AND resume_id = ?"
          ).get(jobId, resumeId);
          if (existing) {
            taskResults.push({ id: existing.id });
            continue;
          }
        }
        taskResults.push({ id: null, jobId, error: e.code });
      }
    }
    const taskIds = taskResults.filter(r => r.id).map(r => r.id);
    const failedJobIds = taskResults.filter(r => !r.id).map(r => r.jobId);

    // 所有任务都创建失败 → 直接抛错，不返回 processing
    if (taskIds.length === 0 && failedJobIds.length > 0) {
      const err = new Error('所有任务创建失败，请检查队列状态');
      err.code = 'ERR_30';
      err.httpStatus = 409;
      throw err;
    }

    // 如果有新任务加入，检查队列状态后决定是否启动
    let currentState = null;
    if (taskIds.length > 0) {
      currentState = db.prepare('SELECT status FROM queue_state WHERE id = 1').get();
      if (currentState && (currentState.status === 'idle' || currentState.status === 'paused')) {
        try {
          queue.start();
        } catch (err) {
          errorLog(err.code || 'START_FAIL', `队列启动失败: ${err.message}`);
          const e = new Error(`队列启动失败: ${err.message}`);
          e.code = err.code || 'QUEUE_START_FAIL';
          e.httpStatus = 503;
          throw e;
        }
      }
      // running: 引擎已在运行，新任务会被自动拾取，跳过
      // frozen: 不启动队列，但任务已创建，下方提示用户
    }
    // frozen 状态提示
    if (currentState && currentState.status === 'frozen') {
      const result = { status: 'processing', taskIds, warning: '队列已冻结，创建任务后不会自动运行。请先到队列页面解冻队列，然后手动启动。' };
      if (failedJobIds.length > 0) result.failedJobIds = failedJobIds;
      return result;
    }
    const result = { status: 'processing', taskIds };
    if (failedJobIds.length > 0) {
      result.warning = '部分任务创建失败';
      result.failedJobIds = failedJobIds;
    }
    return result;
  }

  // 3. 所有岗位已有匹配结果 → 直接生成报告
  const report = await generateMatchReport(resumeId, jobIds);
  return report;
}
