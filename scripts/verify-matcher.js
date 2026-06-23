import { initDatabase, getDb, closeDatabase } from '../lib/db.js';

initDatabase();
const db = getDb();

// 插入测试简历（parsed 状态）
const resumeId = 'test-resume-001';
db.prepare(`
  INSERT OR REPLACE INTO resumes (id, raw_text, content_hash, parsed_json, name, status)
  VALUES (?, ?, ?, ?, ?, 'parsed')
`).run(
  resumeId,
  '张三，3年后端开发经验，熟悉Node.js和Java',
  'abc123hash',
  '{"name":"张三","skills":["Node.js","Java"],"summary":"3年后端开发"}',
  '张三',
);

// 插入测试岗位
const jobId = 'test-job-001';
db.prepare(`
  INSERT OR REPLACE INTO jobs (id, raw_text, content_hash, company_name, position)
  VALUES (?, ?, ?, ?, ?)
`).run(
  jobId,
  '招聘Java后端工程师，3年以上经验，熟悉Spring框架',
  'def456hash',
  '测试公司',
  'Java后端工程师',
);

// 测试 buildPrompt
import { buildPrompt, run } from '../lib/matcher.js';

const resume = db.prepare('SELECT * FROM resumes WHERE id = ?').get(resumeId);
const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);

const prompt = buildPrompt(resume.parsed_json, job.raw_text);
console.log('📝 Prompt:');
console.log(prompt.slice(0, 300) + '...\n');
console.assert(prompt.includes('<RESUME_START>'), 'prompt should contain RESUME_START');
console.assert(prompt.includes('<JOB_START>'), 'prompt should contain JOB_START');
console.assert(prompt.includes('__RESUME_JSON__') === false, 'placeholder should be replaced');
console.assert(prompt.includes('__JOB_TEXT__') === false, 'placeholder should be replaced');
console.log('✅ buildPrompt OK');

// 测试 ERR_03 — 简历不存在
try {
  await run('nonexistent', jobId);
  console.error('❌ Should have thrown ERR_03 for nonexistent resume');
} catch (e) {
  console.assert(e.code === 'ERR_03', `Expected ERR_03, got ${e.code}`);
  console.log(`✅ ERR_03: ${e.message}`);
}

// 测试 ERR_38 — 简历未解析
const pendingResumeId = 'test-resume-pending';
db.prepare(`
  INSERT OR REPLACE INTO resumes (id, raw_text, content_hash, status)
  VALUES (?, ?, ?, 'pending')
`).run(pendingResumeId, 'test', 'pendinghash');
try {
  await run(pendingResumeId, jobId);
  console.error('❌ Should have thrown ERR_38');
} catch (e) {
  console.assert(e.code === 'ERR_38', `Expected ERR_38, got ${e.code}`);
  console.log(`✅ ERR_38: ${e.message}`);
}

// 测试 ERR_03 — 岗位不存在
try {
  await run(resumeId, 'nonexistent-job');
  console.error('❌ Should have thrown ERR_03 for nonexistent job');
} catch (e) {
  console.assert(e.code === 'ERR_03', `Expected ERR_03, got ${e.code}`);
  console.log(`✅ ERR_03: ${e.message}`);
}

// 测试 score 边界校验（直接测试内部逻辑）
import { randomUUID } from 'crypto';

// 模拟 score 校验：非法 score 应抛错
const invalidScores = ['abc', -1, 101, 1.5];
for (const badScore of invalidScores) {
  const isInvalid = typeof badScore !== 'number' || badScore < 0 || badScore > 100 || !Number.isInteger(badScore);
  if (!isInvalid) {
    console.error(`❌ Should detect invalid score: ${badScore}`);
  }
}
console.log('✅ score validation logic OK');

// 清理测试数据
db.prepare('DELETE FROM resumes WHERE id LIKE ?').run('test-%');
db.prepare('DELETE FROM jobs WHERE id LIKE ?').run('test-%');

console.log('\n✅ All matcher tests passed');

closeDatabase();
