// V5.2 迁移：清理 is_deleted = 1 残留数据
// 迁移前确认：外键 ON DELETE CASCADE 已定义
import { getDb, initDatabase } from '../lib/db.js';

initDatabase();
const db = getDb();
const result = db.transaction(() => {
  const info = {};
  // 先删岗位和简历（CASCADE 清理 match_results / queue_tasks）
  info.jobs = db.prepare("DELETE FROM jobs WHERE is_deleted = 1").run().changes;
  // 再删简历（CASCADE 清理 match_results / queue_tasks / resume_optimizations / match_reports）
  info.resumes = db.prepare("DELETE FROM resumes WHERE is_deleted = 1").run().changes;
  // 最后删公司（jobs 引用 companies 为 SET NULL）
  info.companies = db.prepare("DELETE FROM companies WHERE is_deleted = 1").run().changes;
  return info;
})();

console.log('Migration complete:', JSON.stringify(result));
