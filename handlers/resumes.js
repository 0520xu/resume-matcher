import { randomUUID } from 'crypto';
import { getDb } from '../lib/db.js';
import { cleanText, contentHash } from '../lib/sanitize.js';
import { extract, checkMagic } from '../lib/extractor.js';
import { parseResume, saveParseResult } from '../lib/parser.js';
import { generateResumeOptimization } from '../lib/report-generator.js';
import { chatWithVision } from '../lib/llm.js';
import { writeFileSync, unlinkSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_DIR = join(__dirname, '..', 'data', 'tmp');

/** 视觉 API Prompt：逐字完整转录图片中的文字 */
const RESUME_VISION_PROMPT = `请将图片中的文字逐字完整转录出来，保留原始格式。不要添加、删减或改写任何内容。如果图片中不包含文字，返回空字符串。`;

/** POST /api/resumes — 创建简历（status = pending，不触发解析） */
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
  const title = body.title || null;
  db.prepare('INSERT INTO resumes (id, raw_text, content_hash, title) VALUES (?, ?, ?, ?)').run(id, cleaned, hash, title);
  return { id };
}

/** POST /api/resumes/parse — 创建并提交解析 */
export async function createAndParse(body) {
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
  const title = body.title || null;
  db.prepare('INSERT INTO resumes (id, raw_text, content_hash, title) VALUES (?, ?, ?, ?)').run(id, cleaned, hash, title);

  // 立即调 AI 解析
  const parseResult = await parseResume(cleaned);
  saveParseResult(id, parseResult);

  if (parseResult.success) {
    return { id, status: 'parsed', parsed: true, name: parseResult.data.name };
  }
  return { id, status: 'failed', parsed: false, error: parseResult.error };
}

/** GET /api/resumes — 简历列表 */
export async function list(query) {
  const db = getDb();
  const page = Math.max(1, parseInt(query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit) || 20));
  const offset = (page - 1) * limit;
  const status = query.status;
  const search = query.search;
  let where = '1=1';
  const params = [];
  if (status) { where += ' AND status = ?'; params.push(status); }
  if (search) { where += ' AND (name LIKE ? OR raw_text LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM resumes WHERE ${where}`).get(...params).cnt;
  const items = db.prepare(
    `SELECT id, name, phone, email, title, status, source_type, error_message, created_at, updated_at FROM resumes WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);
  return { items, total, page, limit, total_pages: Math.ceil(total / limit) };
}

/** GET /api/resumes/:id — 简历详情 */
export async function get(id) {
  const db = getDb();
  const row = db.prepare(
    `SELECT id, raw_text, parsed_json, name, phone, email, title, summary, skills, experience, education, status, error_message, created_at, updated_at FROM resumes WHERE id = ?`
  ).get(id);
  if (!row) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  if (row.parsed_json) { try { row.parsed_json = JSON.parse(row.parsed_json); } catch {} }
  return row;
}

/** DELETE /api/resumes/:id — 删除简历（物理删除） */
export async function remove(id) {
  const db = getDb();
  const row = db.prepare('SELECT id FROM resumes WHERE id = ?').get(id);
  if (!row) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  db.prepare('DELETE FROM resumes WHERE id = ?').run(id);
  return { id };
}

/** POST /api/resumes/batch-delete — 批量删除简历 */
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
      const row = db.prepare('SELECT id FROM resumes WHERE id = ?').get(id);
      if (!row) { notFound++; continue; }
      db.prepare('DELETE FROM resumes WHERE id = ?').run(id);
      deleted++;
    }
    return { deleted, not_found: notFound };
  })();
  return result;
}

/** POST /api/resumes/:id/parse — 提交解析（实际调用 AI） */
export async function submitParse(id) {
  const db = getDb();
  const row = db.prepare('SELECT id, status, raw_text FROM resumes WHERE id = ?').get(id);
  if (!row) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  if (row.status === 'parsing') {
    const err = new Error('简历正在解析中');
    err.code = 'ERR_04';
    err.httpStatus = 409;
    throw err;
  }
  db.prepare("UPDATE resumes SET status = 'parsing', error_message = NULL, updated_at = datetime('now','localtime') WHERE id = ?").run(id);

  // 实际调用 AI 解析
  const parseResult = await parseResume(row.raw_text);
  saveParseResult(id, parseResult);

  if (parseResult.success) {
    return { id, status: 'parsed', name: parseResult.data.name };
  }
  return { id, status: 'failed', error: parseResult.error };
}

/** POST /api/resumes/upload — 上传文件，视觉 API 提取文字后创建 （status: pending） */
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

  // 图片 → 视觉 API 提取文字
  if (isImage) {
    const buf = Buffer.from(file_data, 'base64');
    checkMagic(buf, '.' + ext);
    const result = await chatWithVision(file_data, RESUME_VISION_PROMPT);
    const db = getDb();
    const id = randomUUID();
    const cleaned = cleanText(result || '');
    const hash = contentHash(cleaned);
    const title = body.title || null;
    db.prepare(
      'INSERT INTO resumes (id, raw_text, content_hash, source_type, title) VALUES (?, ?, ?, ?, ?)'
    ).run(id, cleaned, hash, 'image', title);
    return { id, status: 'pending', source_type: 'image' };
  }

  // 文本文件 → extractor 读取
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
  const id = randomUUID();
  const hash = contentHash(cleanText(extracted.content));
  const title = body.title || null;
  db.prepare(
    'INSERT INTO resumes (id, raw_text, content_hash, source_type, title) VALUES (?, ?, ?, ?, ?)'
  ).run(id, cleanText(extracted.content), hash, extracted.sourceType, title);

  return { id, status: 'pending', source_type: extracted.sourceType };
}

/** POST /api/resumes/:id/optimize — 简历优化（调用 AI 生成优化建议） */
export async function optimize(id, body) {
  const targetIndustry = body?.target_industry || null;
  return await generateResumeOptimization(id, targetIndustry);
}

/** POST /api/resumes/batch-parse — 批量解析简历 */
export async function batchParse(body) {
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0) {
    const err = new Error('缺少 ids 数组');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const results = [];
  for (const id of ids) {
    const row = db.prepare('SELECT id, status, raw_text FROM resumes WHERE id = ?').get(id);
    if (!row || row.status === 'parsing') {
      results.push({ id, status: row?.status === 'parsing' ? 'skipped' : 'not_found' });
      continue;
    }
    db.prepare("UPDATE resumes SET status = 'parsing', error_message = NULL, updated_at = datetime('now','localtime') WHERE id = ?").run(id);
    const parseResult = await parseResume(row.raw_text);
    saveParseResult(id, parseResult);
    results.push({ id, status: parseResult.success ? 'parsed' : 'failed' });
  }
  return { results };
}

/** PUT /api/resumes/:id — 更新简历字段（如 title） */
export async function update(id, body) {
  const db = getDb();
  const row = db.prepare('SELECT id FROM resumes WHERE id = ?').get(id);
  if (!row) {
    const err = new Error('简历不存在');
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  const fields = [];
  const params = [];
  if (body.title !== undefined) { fields.push('title = ?'); params.push(body.title); }
  if (body.raw_text !== undefined) { const c = cleanText(body.raw_text); fields.push('raw_text = ?', 'content_hash = ?'); params.push(c, contentHash(c)); }
  if (fields.length === 0) return { id };
  params.push(id);
  db.prepare(`UPDATE resumes SET ${fields.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...params);
  return { id };
}
