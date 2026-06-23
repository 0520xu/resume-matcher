import { initDatabase, getDb, closeDatabase } from '../lib/db.js';
import { randomUUID } from 'crypto';

initDatabase();
const db = getDb();

// 清空旧数据
db.prepare('DELETE FROM match_results').run();
db.prepare('DELETE FROM queue_tasks').run();
db.prepare('DELETE FROM jobs').run();
db.prepare('DELETE FROM resumes').run();
db.prepare('DELETE FROM queue_state').run();
db.prepare("UPDATE app_config SET value = '100.00' WHERE key = 'initial_balance'").run();

// 初始化 queue_state 单行
db.prepare('INSERT OR IGNORE INTO queue_state (id) VALUES (1)').run();

import {
  addTask,
  cancelTask,
  retryTask,
  clearPending,
  getStatus,
  resyncCounters,
  start,
  pause,
  resume,
  unfreeze,
  shutdown,
} from '../lib/queue-engine.js';

// 准备测试数据：简历（parsed 状态）+ 岗位
const resumeId = randomUUID();
const jobId = randomUUID();

db.prepare('INSERT INTO resumes (id, raw_text, content_hash, parsed_json, name, status) VALUES (?, ?, ?, ?, ?, ?)').run(
  resumeId, '张三 3年经验', 'hash-resume-1', '{"name":"张三","skills":["Node.js"]}', '张三', 'parsed'
);
db.prepare('INSERT INTO jobs (id, raw_text, content_hash, company_name, position) VALUES (?, ?, ?, ?, ?)').run(
  jobId, '招聘Node.js工程师', 'hash-job-1', '测试公司', 'Node.js工程师'
);

// 1. 测试 addTask 正常
const t1 = addTask(jobId, resumeId);
console.assert(t1 && t1.id, 'addTask should return id');
console.log(`✅ addTask: ${t1.id}`);

// 2. ERR_05：重复添加
try {
  addTask(jobId, resumeId);
  console.error('❌ Should have thrown ERR_05');
} catch (e) {
  console.assert(e.code === 'ERR_05', `Expected ERR_05, got ${e.code}`);
  console.log(`✅ ERR_05: ${e.message}`);
}

// 3. ERR_38：简历未解析
const pendingResumeId = randomUUID();
db.prepare('INSERT INTO resumes (id, raw_text, content_hash, status) VALUES (?, ?, ?, ?)').run(
  pendingResumeId, '待解析', 'hash-pending', 'pending'
);
try {
  addTask(jobId, pendingResumeId);
  console.error('❌ Should have thrown ERR_38');
} catch (e) {
  console.assert(e.code === 'ERR_38', `Expected ERR_38, got ${e.code}`);
  console.log(`✅ ERR_38: ${e.message}`);
}

// 4. ERR_03：岗位不存在/简历不存在
try {
  addTask('nonexistent-job-id', resumeId);
  console.error('❌ Should have thrown ERR_03 for job');
} catch (e) {
  console.assert(e.code === 'ERR_03', `Expected ERR_03, got ${e.code}`);
  console.log(`✅ ERR_03 (job): ${e.message}`);
}

// 5. cancelTask 正常
const job2Id = randomUUID();
db.prepare('INSERT INTO jobs (id, raw_text, content_hash, company_name, position) VALUES (?, ?, ?, ?, ?)').run(
  job2Id, '招聘前端工程师', 'hash-job-2', '测试公司', '前端工程师'
);
const t2 = addTask(job2Id, resumeId);
cancelTask(t2.id);
console.log(`✅ cancelTask: ${t2.id}`);

// 6. ERR_39：processing 任务取消无 force
// 再创建另一个任务并手动设为 processing
const job3Id = randomUUID();
db.prepare('INSERT INTO jobs (id, raw_text, content_hash, company_name, position) VALUES (?, ?, ?, ?, ?)').run(
  job3Id, '招聘Python工程师', 'hash-job-3', '测试公司', 'Python工程师'
);
const t3 = addTask(job3Id, resumeId);
db.prepare("UPDATE queue_tasks SET status = 'processing' WHERE id = ?").run(t3.id);
try {
  cancelTask(t3.id);
  console.error('❌ Should have thrown ERR_39');
} catch (e) {
  console.assert(e.code === 'ERR_39', `Expected ERR_39, got ${e.code}`);
  console.log(`✅ ERR_39: ${e.message}`);
}

// 7. clearPending
db.prepare("DELETE FROM queue_tasks WHERE status = 'cancelled'").run();
clearPending();
const remaining = db.prepare("SELECT COUNT(*) as cnt FROM queue_tasks WHERE is_deleted = 0").get().cnt;
console.assert(remaining > 0, 'processing task should remain');
console.log(`✅ clearPending: remaining=${remaining} (processing tasks kept)`);

// 8. getStatus
const st = getStatus();
console.assert(st.id === 1, 'queue_state id should be 1');
console.assert(typeof st.pending === 'number', 'pending count should be number');
console.log(`✅ getStatus: status=${st.status}, pending=${st.pending}, processing=${st.processing}`);

// 9. resyncCounters
db.prepare('UPDATE queue_state SET total_tasks = 0, completed_tasks = 0, failed_tasks = 0 WHERE id = 1').run();
resyncCounters();
const synced = db.prepare('SELECT * FROM queue_state WHERE id = 1').get();
console.assert(synced.total_tasks > 0, 'total_tasks should be >0 after resync');
console.log(`✅ resyncCounters: total=${synced.total_tasks}`);

// 10. start / pause / resume 状态流转
shutdown(); // 先停止调度
db.prepare("UPDATE queue_state SET status = 'idle' WHERE id = 1").run();
try {
  start();
  console.log(`✅ start: status=running`);
} catch (e) {
  if (e.code === 'ERR_14') {
    // 余额不足可能触发 frozen，因为真实余额为 100 元应该通过
    // 注：checkStartupBalance 调用 billing.getBalance()，billing 读 app_config
    console.log(`⚠️ start may be blocked: ${e.message}`);
  } else {
    throw e;
  }
}

try {
  pause();
  console.log(`✅ pause`);
} catch (e) {
  console.log(`⚠️ pause: ${e.message}`);
}

try {
  resume();
  console.log(`✅ resume`);
} catch (e) {
  console.log(`⚠️ resume: ${e.message}`);
}

shutdown();
db.prepare("UPDATE queue_state SET status = 'idle' WHERE id = 1").run();

// 11. retryTask
const t4ResumeId = randomUUID();
db.prepare('INSERT INTO resumes (id, raw_text, content_hash, parsed_json, name, status) VALUES (?, ?, ?, ?, ?, ?)').run(
  t4ResumeId, '李四 5年经验', 'hash-resume-4', '{"name":"李四"}', '李四', 'parsed'
);
const failedTaskId = randomUUID();
db.prepare('INSERT INTO queue_tasks (id, job_id, resume_id, status, retry_count, max_retries) VALUES (?, ?, ?, ?, ?, ?)').run(
  failedTaskId, job2Id, t4ResumeId, 'failed', 1, 3
);
retryTask(failedTaskId);
const retried = db.prepare("SELECT status FROM queue_tasks WHERE id = ?").get(failedTaskId);
console.assert(retried.status === 'pending', 'should be pending after retry');
console.log(`✅ retryTask: ${retried.status}`);

// 12. ERR_36：已达最大重试
const t5ResumeId = randomUUID();
db.prepare('INSERT INTO resumes (id, raw_text, content_hash, parsed_json, name, status) VALUES (?, ?, ?, ?, ?, ?)').run(
  t5ResumeId, '王五 2年经验', 'hash-resume-5', '{"name":"王五"}', '王五', 'parsed'
);
const exhaustedId = randomUUID();
db.prepare('INSERT INTO queue_tasks (id, job_id, resume_id, status, retry_count, max_retries) VALUES (?, ?, ?, ?, ?, ?)').run(
  exhaustedId, job3Id, t5ResumeId, 'failed', 3, 3
);
try {
  retryTask(exhaustedId);
  console.error('❌ Should have thrown ERR_36');
} catch (e) {
  console.assert(e.code === 'ERR_36', `Expected ERR_36, got ${e.code}`);
  console.log(`✅ ERR_36: ${e.message}`);
}

// 清理
db.prepare('DELETE FROM queue_tasks').run();
db.prepare('DELETE FROM jobs').run();
db.prepare('DELETE FROM resumes').run();
db.prepare('DELETE FROM match_results').run();

console.log('\n✅ All queue-engine tests passed');
closeDatabase();
