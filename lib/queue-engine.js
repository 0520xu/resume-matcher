import { getDb } from './db.js';
import { run as matcherRun } from './matcher.js';
import { charge, checkStartupBalance, getBalance } from './billing.js';
import { randomUUID } from 'crypto';

const ENGINE_TIMEOUT = 45000;
const DELAY_MS = 30000;
const CIRCUIT_BREAKER_THRESHOLD = 5;
const CIRCUIT_BREAKER_RESET = 30000;

let engineRunning = false;
let engineTimer = null;
let timeoutTimer = null;

const circuitBreaker = { failures: 0, openUntil: 0, state: 'closed' };

// ─── 事件回调（由 sse.js 注入） ───
export let onTaskComplete = null;
export let onTaskFailed = null;
export let onQueueProgress = null;
export let onQueueFrozen = null;

export function setEventHandlers(handlers) {
  if (handlers.onTaskComplete) onTaskComplete = handlers.onTaskComplete;
  if (handlers.onTaskFailed) onTaskFailed = handlers.onTaskFailed;
  if (handlers.onQueueProgress) onQueueProgress = handlers.onQueueProgress;
  if (handlers.onQueueFrozen) onQueueFrozen = handlers.onQueueFrozen;
}

// ─── 内部工具 ───

function updateQueueStatus(status, extra = {}) {
  const db = getDb();
  const sets = Object.keys(extra).map(k => `${k} = ?`).join(', ');
  const vals = Object.values(extra);
  if (sets) {
    db.prepare(`UPDATE queue_state SET status = ?, ${sets}, updated_at = datetime('now','localtime') WHERE id = 1`).run(status, ...vals);
  } else {
    db.prepare("UPDATE queue_state SET status = ?, updated_at = datetime('now','localtime') WHERE id = 1").run(status);
  }
  broadcastProgress();
}

function getQueueStatus() {
  const db = getDb();
  const state = db.prepare('SELECT * FROM queue_state WHERE id = 1').get();
  const pending = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'pending'").get().cnt;
  const processing = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'processing'").get().cnt;
  const completed = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'completed'").get().cnt;
  const failed = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'failed'").get().cnt;
  return { ...state, pending, processing, completed, failed };
}

function broadcastProgress() {
  if (onQueueProgress) {
    const s = getQueueStatus();
    onQueueProgress({ status: s.status, completed: s.completed, failed: s.failed, total: s.pending + s.processing + s.completed + s.failed });
  }
}

// ─── API ───

export function addTask(jobId, resumeId, force = false) {
  const db = getDb();

  // 检查已存在——8.5 幂等表
  const existing = db.prepare("SELECT id, status FROM queue_tasks WHERE job_id = ? AND resume_id = ?").get(jobId, resumeId);
  if (existing) {
    if (existing.status === 'completed' && !force) {
      const err = new Error('任务已完成，如需重建请使用 force=true');
      err.code = 'ERR_05'; throw err;
    }
    if (existing.status === 'pending' || existing.status === 'processing') {
      const err = new Error('任务已存在且未完成');
      err.code = 'ERR_05'; throw err;
    }
    // failed/cancelled 允许重建，或 force=true 重建 completed
    if (force || existing.status === 'failed' || existing.status === 'cancelled') {
      db.prepare("UPDATE queue_tasks SET status = 'pending', retry_count = 0, error_message = NULL, updated_at = datetime('now','localtime') WHERE id = ?").run(existing.id);
      return { id: existing.id };
    }
    const err = new Error('任务已存在');
    err.code = 'ERR_05'; throw err;
  }

  // ERR_38：简历未解析
  const resume = db.prepare('SELECT status FROM resumes WHERE id = ?').get(resumeId);
  if (!resume) { const e = new Error('简历不存在'); e.code = 'ERR_03'; throw e; }
  if (resume.status !== 'parsed') { const e = new Error('简历未解析'); e.code = 'ERR_38'; throw e; }

  // ERR_30：队列满
  const count = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks").get().cnt;
  if (count >= 200) { const e = new Error('队列已满（上限 200）'); e.code = 'ERR_30'; throw e; }

  // 检查岗位
  const job = db.prepare('SELECT id FROM jobs WHERE id = ?').get(jobId);
  if (!job) { const e = new Error('岗位不存在'); e.code = 'ERR_03'; throw e; }

  const id = randomUUID();
  db.prepare('INSERT INTO queue_tasks (id, job_id, resume_id) VALUES (?, ?, ?)').run(id, jobId, resumeId);

  // 更新 queue_state 计数器
  db.prepare('UPDATE queue_state SET total_tasks = total_tasks + 1, updated_at = datetime(\'now\',\'localtime\') WHERE id = 1').run();
  broadcastProgress();
  return { id };
}

export function addBatch(entries, force = false) {
  const results = [];
  for (const { jobId, resumeId } of entries) {
    try { results.push({ ...addTask(jobId, resumeId, force), jobId, resumeId }); }
    catch (e) { results.push({ jobId, resumeId, error: e.code }); }
  }
  return results;
}

export function start() {
  const db = getDb();
  const state = db.prepare('SELECT * FROM queue_state WHERE id = 1').get();

  if (state.status !== 'idle' && state.status !== 'paused') {
    const err = new Error(`当前状态为 ${state.status}，无法启动`);
    err.code = 'ERR_31'; throw err;
  }

  // 启动时余额检查
  if (!checkStartupBalance()) {
    updateQueueStatus('frozen', { started_at: new Date().toISOString().slice(0, 19) });
    if (onQueueFrozen) onQueueFrozen({ reason: '余额不足' });
    const err = new Error('余额不足以支付最低调用费用');
    err.code = 'ERR_14'; throw err;
  }

  updateQueueStatus('running', { started_at: new Date().toISOString().slice(0, 19) });
  if (!engineRunning) { engineRunning = true; scheduleNext(); scheduleTimeoutCheck(); }
}

export function pause() {
  const state = getQueueStatus();
  if (state.status !== 'running') { const e = new Error('队列未运行'); e.code = 'ERR_31'; throw e; }
  updateQueueStatus('paused');
}

export function resume() {
  const state = getQueueStatus();
  if (state.status !== 'paused') { const e = new Error('队列未暂停'); e.code = 'ERR_31'; throw e; }
  updateQueueStatus('running');
  if (!engineRunning) { engineRunning = true; scheduleNext(); scheduleTimeoutCheck(); }
}

export function unfreeze() {
  const db = getDb();
  const state = db.prepare('SELECT * FROM queue_state WHERE id = 1').get();
  if (state.status !== 'frozen') { const e = new Error('队列未冻结'); e.code = 'ERR_32'; throw e; }
  circuitBreaker.state = 'closed';
  circuitBreaker.failures = 0;
  updateQueueStatus('idle');
}

export function cancelTask(taskId, force = false) {
  const db = getDb();
  const task = db.prepare('SELECT status FROM queue_tasks WHERE id = ?').get(taskId);
  if (!task) { const e = new Error('任务不存在'); e.code = 'ERR_03'; throw e; }
  if (task.status === 'processing' && !force) { const e = new Error('任务正在处理，如需强制取消请使用 force=true'); e.code = 'ERR_39'; throw e; }
  if (task.status === 'completed' || task.status === 'cancelled') { const e = new Error('状态不可回退'); e.code = 'ERR_06'; throw e; }
  db.prepare("UPDATE queue_tasks SET status = 'cancelled', updated_at = datetime('now','localtime') WHERE id = ?").run(taskId);
  broadcastProgress();
}

export function retryTask(taskId) {
  const db = getDb();
  const task = db.prepare('SELECT status, retry_count, max_retries FROM queue_tasks WHERE id = ?').get(taskId);
  if (!task) { const e = new Error('任务不存在'); e.code = 'ERR_03'; throw e; }
  if (task.status !== 'failed') { const e = new Error('仅失败任务可重试'); e.code = 'ERR_04'; throw e; }
  if (task.retry_count >= task.max_retries) { const e = new Error('已达最大重试次数'); e.code = 'ERR_36'; throw e; }
  db.prepare("UPDATE queue_tasks SET status = 'pending', updated_at = datetime('now','localtime') WHERE id = ?").run(taskId);
  broadcastProgress();
}

export function clearPending() {
  const db = getDb();
  db.prepare("DELETE FROM queue_tasks WHERE status = 'pending'").run();
  broadcastProgress();
}

export function getStatus() {
  return getQueueStatus();
}

export function resyncCounters() {
  const db = getDb();
  const total = db.prepare('SELECT COUNT(*) as cnt FROM queue_tasks').get().cnt;
  const completed = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'completed'").get().cnt;
  const failed = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'failed'").get().cnt;
  db.prepare('UPDATE queue_state SET total_tasks = ?, completed_tasks = ?, failed_tasks = ?, updated_at = datetime(\'now\',\'localtime\') WHERE id = 1').run(total, completed, failed);
  broadcastProgress();
}

export function shutdown() {
  engineRunning = false;
  if (engineTimer) { clearTimeout(engineTimer); engineTimer = null; }
  if (timeoutTimer) { clearInterval(timeoutTimer); timeoutTimer = null; }
}

// ─── 调度循环 ───

function scheduleNext() {
  if (!engineRunning) return;
  engineTimer = setTimeout(doTick, 100);
}

function doTick() {
  if (!engineRunning) return;

  const state = getQueueStatus();
  if (state.status !== 'running') { engineRunning = false; return; }

  // 熔断器检查
  if (circuitBreaker.state === 'open') {
    if (Date.now() < circuitBreaker.openUntil) { engineTimer = setTimeout(doTick, 5000); return; }
    circuitBreaker.state = 'half-open';
  }

  // 统计 processing 数，对比 concurrency_limit
  const processingCount = state.processing;
  const available = state.concurrency_limit - processingCount;
  if (available <= 0) { engineTimer = setTimeout(doTick, 1000); return; }

  // 取下一个 pending 任务
  const db = getDb();
  const task = db.prepare("SELECT * FROM queue_tasks WHERE status = 'pending' ORDER BY created_at ASC LIMIT 1").get();
  if (!task) {
    // 无 pending 任务时自动进入 idle
    if (processingCount === 0) {
      updateQueueStatus('idle');
      engineRunning = false;
    } else {
      engineTimer = setTimeout(doTick, 1000);
    }
    return;
  }

  processTask(task);
}

// ─── 单任务处理 ───

async function processTask(task) {
  const db = getDb();

  // 标记 processing
  db.prepare("UPDATE queue_tasks SET status = 'processing', updated_at = datetime('now','localtime') WHERE id = ?").run(task.id);
  db.prepare('UPDATE queue_state SET last_started_task_id = ?, updated_at = datetime(\'now\',\'localtime\') WHERE id = 1').run(task.id);
  broadcastProgress();

  let lastError = null;
  for (let attempt = 0; attempt <= task.max_retries; attempt++) {
    if (!engineRunning) break;
    if (attempt > 0) {
      // 8.7 退避策略
      const delays = [0, 5000, 15000];
      const delay = delays[attempt - 1] || 15000;
      await new Promise(r => setTimeout(r, delay));
    }

    try {
      const result = await matcherRun(task.resume_id, task.job_id);

      // 计费
      charge(result.llmTokens.input, result.llmTokens.output);

      // 成功
      circuitBreaker.failures = 0;
      circuitBreaker.state = 'closed';

      db.prepare("UPDATE queue_tasks SET status = 'completed', result_id = ?, error_message = NULL, retry_count = ?, updated_at = datetime('now','localtime') WHERE id = ?")
        .run(result.id, attempt, task.id);
      db.prepare('UPDATE queue_state SET completed_tasks = completed_tasks + 1, updated_at = datetime(\'now\',\'localtime\') WHERE id = 1').run();

      if (onTaskComplete) onTaskComplete({ resumeId: task.resume_id, jobId: task.job_id, matchResultId: result.id, score: result.score });
      break;

    } catch (err) {
      lastError = err;

      // 以下错误码触发重试
      const retryable = ['ERR_12', 'ERR_41', 'ERR_44'];
      if (!retryable.includes(err.code)) {
        // 非重试错误直接失败
        markFailed(task, err);
        break;
      }

      // ERR_44/ERR_12 → 熔断器计数
      if (err.code === 'ERR_44' || err.code === 'ERR_12') {
        circuitBreaker.failures++;
        if (circuitBreaker.failures >= CIRCUIT_BREAKER_THRESHOLD) {
          circuitBreaker.state = 'open';
          circuitBreaker.openUntil = Date.now() + CIRCUIT_BREAKER_RESET;
          queueFreeze(`API 连续 ${CIRCUIT_BREAKER_THRESHOLD} 次故障，熔断 30s`);
          markFailed(task, new Error(`API 熔断器开启`), 'ERR_41');
          return;
        }
      }

      // 最后一次重试也失败
      if (attempt >= task.max_retries) {
        markFailed(task, err);
      }
    }
  }

  // 完成后等待间隔，再调度下一个
  const state = getQueueStatus();
  if (state.status === 'running') {
    engineTimer = setTimeout(doTick, state.delay_seconds * 1000 || DELAY_MS);
  }

  broadcastProgress();
}

function markFailed(task, err, overrideCode) {
  const db = getDb();
  const code = overrideCode || err.code || 'ERR_44';
  const message = err.message || '未知错误';
  db.prepare("UPDATE queue_tasks SET status = 'failed', error_message = ?, retry_count = retry_count + 1, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(`[${code}] ${message}`, task.id);
  db.prepare('UPDATE queue_state SET failed_tasks = failed_tasks + 1, updated_at = datetime(\'now\',\'localtime\') WHERE id = 1').run();
  if (onTaskFailed) onTaskFailed({
    resumeId: task.resume_id,
    jobId: task.job_id,
    errorCode: code,
    errorMessage: message
  });
}

function queueFreeze(reason) {
  updateQueueStatus('frozen');
  if (onQueueFrozen) onQueueFrozen({ reason });
}

// ─── 超时巡检 ───

function scheduleTimeoutCheck() {
  timeoutTimer = setInterval(() => {
    const db = getDb();
    // processing 超过 45s 判定卡死
    const stuck = db.prepare(`
      SELECT * FROM queue_tasks
      WHERE status = 'processing'        AND (julianday('now') - julianday(updated_at)) * 86400 > ?
    `).all(ENGINE_TIMEOUT / 1000);

    for (const task of stuck) {
      markFailed(task, new Error('处理超时'), 'ERR_12');
    }
    broadcastProgress();
  }, 30000);
}
