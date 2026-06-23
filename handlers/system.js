import { getDb } from '../lib/db.js';

/** GET /api/status — 系统状态（白名单） */
export async function status() {
  const db = getDb();
  const qs = db.prepare('SELECT * FROM queue_state WHERE id = 1').get() || {};
  const resumeCount = db.prepare('SELECT COUNT(*) as cnt FROM resumes').get().cnt;
  const jobCount = db.prepare('SELECT COUNT(*) as cnt FROM jobs').get().cnt;
  const matchCount = db.prepare('SELECT COUNT(*) as cnt FROM match_results').get().cnt;
  return {
    status: qs.status || 'idle',
    version: 'V5.2',
    stats: { resumes: resumeCount, jobs: jobCount, matches: matchCount },
  };
}

/** POST /api/shutdown — 优雅关闭 */
export async function shutdown() {
  // 通知队列引擎停止
  const { shutdown: stopQueue } = await import('../lib/queue-engine.js');
  stopQueue();
  // 在响应后 server.js 会监听并退出
  return { ok: true, message: '关闭信号已发送' };
}
