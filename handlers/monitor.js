import { getDb } from '../lib/db.js';

/** GET /api/monitor/task-stats — 任务统计 */
export async function taskStats() {
  const db = getDb();
  const qs = db.prepare('SELECT * FROM queue_state WHERE id = 1').get() || {};
  return {
    status: qs.status || 'idle',
    total_tasks: qs.total_tasks || 0,
    completed_tasks: qs.completed_tasks || 0,
    failed_tasks: qs.failed_tasks || 0,
    concurrency_limit: qs.concurrency_limit || 1,
    delay_seconds: qs.delay_seconds || 30,
  };
}

/** GET /api/monitor/db-stats — 数据库统计 */
export async function dbStats() {
  const db = getDb();
  const resumes = db.prepare('SELECT COUNT(*) as cnt FROM resumes').get().cnt;
  const jobs = db.prepare('SELECT COUNT(*) as cnt FROM jobs').get().cnt;
  const matches = db.prepare('SELECT COUNT(*) as cnt FROM match_results').get().cnt;
  const pending = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'pending'").get().cnt;
  const processing = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE status = 'processing'").get().cnt;
  return { resumes, jobs, matches, pending_tasks: pending, processing_tasks: processing };
}

/** GET /api/monitor/usage-stats — 用量统计 */
export async function usageStats() {
  const db = getDb();
  const today = db.prepare("SELECT COALESCE(SUM(cost),0) as total FROM usage_records WHERE type = 'daily' AND record_date = date('now','localtime')").get().total;
  const month = db.prepare("SELECT COALESCE(SUM(cost),0) as total FROM usage_records WHERE type = 'monthly' AND record_date LIKE strftime('%Y-%m', 'now','localtime') || '%'").get().total;
  return { today_cost: today, month_cost: month };
}

/** GET /api/monitor/balance — 余额监控 */
export async function balance() {
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'initial_balance'").get();
  const balance = row ? parseFloat(row.value) || 0 : 0;
  const daily = db.prepare("SELECT value FROM app_config WHERE key = 'daily_limit'").get();
  const monthly = db.prepare("SELECT value FROM app_config WHERE key = 'monthly_limit'").get();
  return { balance, daily_limit: daily ? parseFloat(daily.value) || 0 : 0, monthly_limit: monthly ? parseFloat(monthly.value) || 0 : 0 };
}
