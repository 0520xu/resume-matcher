import { mkdirSync, writeFileSync, appendFileSync, readdirSync, unlinkSync, existsSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { maskSensitive } from './sanitize.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const LOG_DIR = join(__dirname, '..', 'data', 'logs');
const RETENTION_DAYS = 30;

function ensureDir() {
  mkdirSync(LOG_DIR, { recursive: true });
}

function today() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function ts() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function write(type, line) {
  ensureDir();
  const file = join(LOG_DIR, `${type}-${today()}.log`);
  appendFileSync(file, `[${ts()}] ${line}\n`, 'utf8');
}

/** 清理 30 天前的旧日志 */
export function cleanExpiredLogs() {
  if (!existsSync(LOG_DIR)) return;
  const cutoff = Date.now() - RETENTION_DAYS * 86400000;
  for (const f of readdirSync(LOG_DIR)) {
    const match = f.match(/^\w+-(\d{4}-\d{2}-\d{2})\.log$/);
    if (!match) continue;
    const fileDate = new Date(match[1] + 'T00:00:00');
    if (fileDate.getTime() < cutoff) {
      try { unlinkSync(join(LOG_DIR, f)); } catch { /* best effort */ }
    }
  }
}

/** 访问日志：HTTP 方法、路径、状态码、耗时(ms) */
export function accessLog(method, path, status, durationMs) {
  write('access', `${method} ${path} ${status} ${durationMs}ms`);
}

/** 错误日志：错误码、信息、堆栈 */
export function errorLog(code, message, stack = '') {
  const safeMsg = maskSensitive(message, 'api_key');
  const safeStack = stack ? maskSensitive(stack, 'api_key') : '';
  write('error', `[${code}] ${safeMsg}`);
  if (safeStack) write('error', `  ${safeStack.replace(/\n/g, '\n  ')}`);
}

/** 任务日志：动作、任务 ID、详情 */
export function taskLog(action, taskId, detail = '') {
  write('task', `${action} ${taskId}${detail ? ' ' + detail : ''}`);
}

/** 计费日志：简历 ID、岗位 ID、Token 数、费用 */
export function billingLog(resumeId, jobId, inputTokens, outputTokens, cost) {
  write('billing', `resume=${resumeId} job=${jobId} in=${inputTokens} out=${outputTokens} cost=${cost.toFixed(6)}`);
}
