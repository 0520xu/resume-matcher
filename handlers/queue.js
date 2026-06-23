import * as queue from '../lib/queue-engine.js';

/** POST /api/queue/add — 添加单任务 */
export async function add(body) {
  const { jobId, resumeId, force } = body;
  if (!jobId || !resumeId) {
    const err = new Error('缺少 jobId 或 resumeId');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  return queue.addTask(jobId, resumeId, !!force);
}

/** POST /api/queue/add-batch — 批量添加 */
export async function addBatch(body) {
  const entries = body.entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    const err = new Error('entries 必须是包含 jobId/resumeId 的非空数组');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  return queue.addBatch(entries, !!body.force);
}

/** GET /api/queue/status — 队列状态 */
export async function getStatus() {
  return queue.getStatus();
}

/** POST /api/queue/start — 启动队列 */
export async function start() {
  return queue.start();
}

/** POST /api/queue/pause — 暂停队列 */
export async function pause() {
  return queue.pause();
}

/** POST /api/queue/resume — 恢复队列 */
export async function resume() {
  return queue.resume();
}

/** POST /api/queue/unfreeze — 解冻队列 */
export async function unfreeze() {
  return queue.unfreeze();
}

/** POST /api/queue/cancel/:taskId — 取消任务 */
export async function cancel(body, params) {
  return queue.cancelTask(params.taskId, !!(body && body.force));
}

/** POST /api/queue/retry/:taskId — 重试任务 */
export async function retry(params) {
  return queue.retryTask(params.taskId);
}

/** DELETE /api/queue/pending — 清空待处理 */
export async function clearPending() {
  return queue.clearPending();
}

/** POST /api/queue/resync-counters — 重新同步计数器 */
export async function resyncCounters() {
  return queue.resyncCounters();
}
