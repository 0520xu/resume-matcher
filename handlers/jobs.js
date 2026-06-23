import { randomUUID } from 'crypto';
import { getDb } from '../lib/db.js';
import { cleanText, contentHash } from '../lib/sanitize.js';
import { extract, checkMagic } from '../lib/extractor.js';
import { chat, chatWithVision } from '../lib/llm.js';
import { charge } from '../lib/billing.js';
import { writeFileSync, unlinkSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_DIR = join(__dirname, '..', 'data', 'tmp');

const VISION_PROMPT = `请识别这张图片中的招聘岗位信息，并以 JSON 格式返回，不要加多余的解释文字。

如果图片包含完整的岗位招聘信息，返回以下字段：
- company_name: 公司名称（字符串）
- position: 职位名称（字符串）
- salary: 薪资范围（字符串，如 "15K-25K"，找不到返回 ""）
- location: 工作地点（字符串，找不到返回 ""）
- job_responsibilities: 岗位职责（字符串，200 字以内摘要）
- job_requirements: 任职要求（字符串，200 字以内摘要）
- full_text: 从图片中提取的完整岗位描述原文（字符串）

如果图片不包含招聘信息，返回：
{"error":"未识别到招聘信息","reason":"具体原因"}

返回格式示例：
{"company_name":"字节跳动","position":"后端开发工程师","salary":"25K-50K","location":"北京","job_responsibilities":"负责...","job_requirements":"本科及以上...","full_text":"..."}`;

/** POST /api/jobs — 创建岗位 */
export async function create(body) {
  const rawText = body.raw_text;
  if (!rawText) {
    const err = new Error('缺少 raw_text 字段');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const cleaned = cleanText(rawText);
  const hash = contentHash(cleaned);
  const id = randomUUID();
  const companyName = body.company_name || '';
  const position = body.position || '';
  const companyId = body.company_id || null;
  db.prepare('INSERT INTO jobs (id, raw_text, content_hash, company_id, company_name, position) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, cleaned, hash, companyId, companyName, position);
  return { id };
}

/** POST /api/jobs/batch — 批量创建 */
export async function batchCreate(body) {
  const entries = body.entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    const err = new Error('entries 必须是包含 raw_text 的非空数组');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const results = [];
  for (const item of entries) {
    try {
      const r = await create(item);
      results.push({ ...r, raw_text: item.raw_text?.slice(0, 50) });
    } catch (e) {
      results.push({ id: null, error: e.code, raw_text: item.raw_text?.slice(0, 50) });
    }
  }
  return { results };
}

/** GET /api/jobs — 岗位列表 */
export async function list(query) {
  const db = getDb();
  const page = Math.max(1, parseInt(query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit) || 20));
  const offset = (page - 1) * limit;
  const search = query.search;
  const applyStatus = query.apply_status;
  let where = '1=1';
  const params = [];
  if (search) { where += ' AND (j.company_name LIKE ? OR j.position LIKE ? OR j.raw_text LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  if (applyStatus) { where += ' AND j.apply_status = ?'; params.push(applyStatus); }
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM jobs j WHERE ${where}`).get(...params).cnt;
  const items = db.prepare(
    `SELECT j.id, j.company_name, j.company_id, j.position, j.source_type, j.apply_status, j.created_at, c.name as company_info_name FROM jobs j LEFT JOIN companies c ON c.id = j.company_id WHERE ${where} ORDER BY j.created_at DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);
  return { items, total, page, limit, total_pages: Math.ceil(total / limit) };
}

/** GET /api/jobs/:id — 岗位详情 */
export async function get(id) {
  const db = getDb();
  const row = db.prepare(
    `SELECT j.*, c.name as company_info_name, c.info as company_info_detail FROM jobs j LEFT JOIN companies c ON c.id = j.company_id WHERE j.id = ?`
  ).get(id);
  if (!row) {
    const err = new Error('岗位不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  return row;
}

/** PUT /api/jobs/:id — 更新岗位 */
export async function update(id, body) {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM jobs WHERE id = ?').get(id);
  if (!existing) {
    const err = new Error('岗位不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  const sets = []; const params = [];
  if (body.raw_text !== undefined) { const c = cleanText(body.raw_text); sets.push('raw_text = ?', 'content_hash = ?'); params.push(c, contentHash(c)); }
  if (body.company_name !== undefined) { sets.push('company_name = ?'); params.push(body.company_name); }
  if (body.position !== undefined) { sets.push('position = ?'); params.push(body.position); }
  if (body.company_id !== undefined) { sets.push('company_id = ?'); params.push(body.company_id); }
  if (sets.length === 0) {
    const err = new Error('未提供更新字段');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  params.push(id);
  db.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return { id };
}

/** PUT /api/jobs/:id/status — 更新岗位投递状态 */
export async function updateStatus(id, body) {
  const applyStatus = body.apply_status;
  const VALID = ['none','applied','interview','rejected','offer','accepted'];
  if (!VALID.includes(applyStatus)) {
    const err = new Error('apply_status 必须是 ' + VALID.join('、'));
    err.code = 'ERR_02';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const row = db.prepare('SELECT id FROM jobs WHERE id = ?').get(id);
  if (!row) {
    const err = new Error('岗位不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  db.prepare("UPDATE jobs SET apply_status = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(applyStatus, id);
  return { id, apply_status: applyStatus };
}

/** DELETE /api/jobs/:id — 删除岗位（物理删除，ON DELETE CASCADE 级联清理） */
export async function remove(id) {
  const db = getDb();
  const row = db.prepare('SELECT id FROM jobs WHERE id = ?').get(id);
  if (!row) {
    const err = new Error('岗位不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  return { id };
}

/** POST /api/jobs/batch-delete — 批量删除岗位（含级联清理） */
export async function batchRemove(body) {
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0) {
    const err = new Error('缺少 ids 数组');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  // 用事务包裹，防止部分删除时无法回滚
  const result = db.transaction(() => {
    let deleted = 0, notFound = 0;
    for (const id of ids) {
      const row = db.prepare('SELECT id FROM jobs WHERE id = ?').get(id);
      if (!row) { notFound++; continue; }
      db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
      deleted++;
    }
    return { deleted, not_found: notFound };
  })();
  return result;
}

/** POST /api/jobs/resync-companies — 同步公司信息 */
export async function resyncCompanies() {
  const db = getDb();
  const info = db.prepare(`
    UPDATE match_results SET
      company_name = (SELECT company_name FROM jobs WHERE jobs.id = match_results.job_id),
      company_id = (SELECT company_id FROM jobs WHERE jobs.id = match_results.job_id),
      company_info = (SELECT info FROM companies WHERE companies.id = match_results.company_id)
  `).run();
  return { updated: info.changes };
}

/** POST /api/jobs/upload — 上传岗位文件（支持图片视觉识别） */
export async function upload(body) {
  const { file_name, file_data } = body;
  if (!file_name || !file_data) {
    const err = new Error('缺少 file_name 或 file_data（Base64）');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }

  const ext = file_name.toLowerCase().split('.').pop();
  const isImage = ['png', 'jpg', 'jpeg'].includes(ext);

  // 图片 → 走 AI 读图（前置魔数校验）
  if (isImage) {
    const buf = Buffer.from(file_data, 'base64');
    checkMagic(buf, '.' + ext);
    const db = getDb();
    try {
      const result = await chatWithVision(file_data, VISION_PROMPT);
      const parsed = JSON.parse(result);
      if (parsed.error) {
        const id = randomUUID();
        const msg = parsed.reason || parsed.error;
        db.prepare('INSERT INTO jobs (id, raw_text, content_hash, source_type) VALUES (?, ?, ?, ?)')
          .run(id, msg, contentHash(msg), 'image');
        return { id, source_type: 'image', warning: '未识别到岗位信息，已按原文存储' };
      }
      const fullText = parsed.full_text || '';
      const id = randomUUID();
      db.prepare(
        'INSERT INTO jobs (id, raw_text, content_hash, company_name, position, source_type) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, fullText, contentHash(cleanText(fullText)), parsed.company_name || '', parsed.position || '', 'image');
      return { id, source_type: 'image', company_name: parsed.company_name, position: parsed.position };
    } catch (err) {
      const id = randomUUID();
      db.prepare('INSERT INTO jobs (id, raw_text, content_hash, source_type) VALUES (?, ?, ?, ?)')
        .run(id, err.message, contentHash(err.message), 'image');
      return { id, source_type: 'image', warning: 'AI 识别失败，已按原文存储' };
    }
  }

  // 非图片 → 走 extractor 路径
  if (!mkdirSync(TMP_DIR, { recursive: true }));
  const buf = Buffer.from(file_data, 'base64');
  const tmpPath = join(TMP_DIR, `${randomUUID()}_${file_name}`);
  writeFileSync(tmpPath, buf);

  let extracted;
  try {
    extracted = await extract(tmpPath);
  } finally {
    try { unlinkSync(tmpPath); } catch {}
  }

  const db = getDb();
  const hash = contentHash(cleanText(extracted.content));

  const id = randomUUID();
  db.prepare(
    'INSERT INTO jobs (id, raw_text, content_hash, source_type) VALUES (?, ?, ?, ?)'
  ).run(id, cleanText(extracted.content), hash, extracted.sourceType);

  return { id, source_type: extracted.sourceType };
}

/** POST /api/jobs/:id/analyze-company — 分析岗位的公司信息，通过 DeepSeek 联网搜索 */
export async function analyzeCompany(params) {
  const db = getDb();
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(params.id);
  if (!job) {
    const err = new Error('岗位不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }

  const companyName = job.company_name || '';
  if (!companyName) {
    const err = new Error('该岗位未填写公司名称，无法查询');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }

  // 查 companies 表缓存
  let companyId = null;
  const existingCompany = db.prepare('SELECT id, info FROM companies WHERE name = ?').get(companyName);
  if (existingCompany && existingCompany.info) {
    try {
      const parsed = JSON.parse(existingCompany.info);
      if (parsed.company_overview) {
        return {
          company_name: companyName,
          search_status: 'success',
          company_overview: parsed.company_overview || '',
          benefits: parsed.benefits || '',
          reputation: parsed.reputation || '',
          growth_potential: parsed.growth_potential || '',
          source: parsed.source || '',
        };
      }
    } catch {}
    companyId = existingCompany.id;
  }

  // 调 AI 联网搜索
  const prompt = `你是一个公司信息查询助手。请搜索"${companyName}"的最新信息，
然后以 JSON 格式返回分析结果，不要加多余的解释文字。

返回字段：
- company_overview: 公司概况（规模、行业、发展方向，200 字以内）
- benefits: 福利待遇信息（五险一金、其他福利等，100 字以内）
- reputation: 公司口碑/评价摘要（100 字以内）
- growth_potential: 公司发展前景分析（100 字以内）
- source: 信息来源说明（50 字以内）

返回格式：
{"company_overview":"...","benefits":"...","reputation":"...","growth_potential":"...","source":"..."}`;

  let llmResult;
  try {
    llmResult = await chat([{ role: 'user', content: prompt }], { timeout: 60000, enableSearch: true });
    charge(llmResult.inputTokens, llmResult.outputTokens);
  } catch (llmErr) {
    const info = JSON.stringify({ error: llmErr.message, searched_at: new Date().toISOString() });
    if (companyId) {
      db.prepare("UPDATE companies SET info = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(info, companyId);
    } else {
      companyId = randomUUID();
      db.prepare('INSERT INTO companies (id, name, info, source_job_id) VALUES (?, ?, ?, ?)').run(companyId, companyName, info, job.id);
    }
    return {
      company_name: companyName,
      search_status: 'failed',
      error: llmErr.message,
      company_overview: '',
      benefits: '',
      reputation: '',
      growth_potential: '',
      source: '',
    };
  }

  let evaluation;
  try {
    evaluation = JSON.parse(llmResult.content);
  } catch {
    evaluation = { company_overview: '', benefits: '', reputation: '', growth_potential: '', source: '' };
  }

  const companyInfo = JSON.stringify({
    ...evaluation,
    searched_at: new Date().toISOString(),
  });

  if (companyId) {
    db.prepare("UPDATE companies SET info = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(companyInfo, companyId);
  } else {
    companyId = randomUUID();
    db.prepare('INSERT INTO companies (id, name, info, source_job_id) VALUES (?, ?, ?, ?)').run(companyId, companyName, companyInfo, job.id);
  }

  return {
    company_name: companyName,
    search_status: 'success',
    company_overview: evaluation.company_overview || '',
    benefits: evaluation.benefits || '',
    reputation: evaluation.reputation || '',
    growth_potential: evaluation.growth_potential || '',
    source: evaluation.source || '',
  };
}

/** POST /api/jobs/batch-analyze-company — 批量分析公司 */
export async function batchAnalyzeCompany(body) {
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0) {
    const err = new Error('缺少 ids 数组');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const results = [];
  let success = 0, failed = 0, skipped = 0;
  for (const id of ids) {
    const job = db.prepare('SELECT id, company_name FROM jobs WHERE id = ?').get(id);
    if (!job || !job.company_name) { skipped++; results.push({ id, status: 'skipped', company_name: job?.company_name || '' }); continue; }
    try {
      const r = await analyzeCompany({ id });
      results.push({ id, status: 'success', company_name: r.company_name });
      success++;
    } catch (e) {
      results.push({ id, status: 'failed', company_name: job.company_name, error: e.message || '未知错误' });
      failed++;
    }
  }
  return { results, summary: { total: ids.length, success, failed, skipped } };
}
