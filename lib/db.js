import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
const DB_PATH = join(DATA_DIR, 'resume-matcher.db');

let db = null;

// 逐条建表（每条独立执行，方便定位错误）
const CREATE_TABLES = [

  `CREATE TABLE IF NOT EXISTS resumes (
    id            TEXT PRIMARY KEY,
    raw_text      TEXT NOT NULL,
    content_hash  TEXT NOT NULL,
    title         TEXT,
    parsed_json   TEXT,
    name          TEXT,
    phone         TEXT,
    email         TEXT,
    summary       TEXT,
    skills        TEXT,
    experience    TEXT,
    education     TEXT,
    status   TEXT DEFAULT 'pending'
      CHECK(status IN ('pending','parsing','parsed','failed')),
    is_deleted    INTEGER DEFAULT 0,
    error_message TEXT,
    created_at    TEXT DEFAULT (datetime('now','localtime')),
    updated_at    TEXT DEFAULT (datetime('now','localtime'))
  )`,

  `CREATE INDEX IF NOT EXISTS idx_resumes_status ON resumes(status)`,
  `CREATE INDEX IF NOT EXISTS idx_resumes_deleted ON resumes(is_deleted)`,

  `CREATE TABLE IF NOT EXISTS companies (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    info        TEXT,
    source_job_id TEXT,
    is_deleted  INTEGER DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now','localtime')),
    updated_at  TEXT DEFAULT (datetime('now','localtime'))
  )`,

  `CREATE INDEX IF NOT EXISTS idx_companies_name ON companies(name)`,
  `CREATE INDEX IF NOT EXISTS idx_companies_deleted ON companies(is_deleted)`,

  `CREATE TABLE IF NOT EXISTS jobs (
    id            TEXT PRIMARY KEY,
    raw_text      TEXT NOT NULL,
    content_hash  TEXT NOT NULL,
    company_id    TEXT,
    company_name  TEXT,
    position      TEXT,
    is_deleted    INTEGER DEFAULT 0,
    apply_status  TEXT DEFAULT 'none'
      CHECK(apply_status IN ('none','applied','interview','rejected','offer','accepted')),
    created_at    TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_jobs_deleted ON jobs(is_deleted)`,

  `CREATE TABLE IF NOT EXISTS match_results (
    id                   TEXT PRIMARY KEY,
    resume_id            TEXT NOT NULL,
    job_id               TEXT NOT NULL,
    score                INTEGER,
    advantage            TEXT,
    weakness             TEXT,
    analysis_detail      TEXT,
    company_id           TEXT,
    company_name         TEXT,
    company_info         TEXT,
    company_search_status TEXT DEFAULT 'pending'
      CHECK(company_search_status IN ('pending','searching','success','timeout','invalid','skipped')),
    is_deleted           INTEGER DEFAULT 0,
    created_at           TEXT DEFAULT (datetime('now','localtime')),
    updated_at           TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_match_resume ON match_results(resume_id)`,
  `CREATE INDEX IF NOT EXISTS idx_match_job ON match_results(job_id)`,
  `CREATE INDEX IF NOT EXISTS idx_match_created ON match_results(created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS queue_tasks (
    id              TEXT PRIMARY KEY,
    job_id          TEXT NOT NULL,
    resume_id       TEXT NOT NULL,
    status   TEXT DEFAULT 'pending'
      CHECK(status IN ('pending','processing','completed','failed','cancelled')),
    retry_count     INTEGER DEFAULT 0,
    max_retries     INTEGER DEFAULT 3,
    error_message   TEXT,
    result_id       TEXT,
    is_deleted      INTEGER DEFAULT 0,
    created_at      TEXT DEFAULT (datetime('now','localtime')),
    updated_at      TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE(job_id, resume_id),
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
    FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE
  )`,

  `CREATE INDEX IF NOT EXISTS idx_queue_status ON queue_tasks(status)`,

  `CREATE TABLE IF NOT EXISTS usage_records (
    id          TEXT PRIMARY KEY,
    record_date TEXT NOT NULL,
    type        TEXT NOT NULL
      CHECK(type IN ('daily','monthly','hourly')),
    input_tokens  INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cost        REAL DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE(record_date, type)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_usage_date ON usage_records(record_date, type)`,

  `CREATE TABLE IF NOT EXISTS queue_state (
    id                  INTEGER PRIMARY KEY CHECK(id = 1),
    status   TEXT DEFAULT 'idle'
      CHECK(status IN ('idle','running','paused','frozen')),
    last_started_task_id TEXT,
    concurrency_limit   INTEGER DEFAULT 1,
    delay_seconds       INTEGER DEFAULT 30,
    total_tasks         INTEGER DEFAULT 0,
    completed_tasks     INTEGER DEFAULT 0,
    failed_tasks        INTEGER DEFAULT 0,
    started_at          TEXT,
    created_at          TEXT DEFAULT (datetime('now','localtime')),
    updated_at          TEXT DEFAULT (datetime('now','localtime'))
  )`,

  `CREATE TABLE IF NOT EXISTS app_config (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    value_type  TEXT DEFAULT 'text'
      CHECK(value_type IN ('text','number','boolean','json')),
    updated_at  TEXT DEFAULT (datetime('now','localtime'))
  )`,
];

// V5.2 迁移 ALTER TABLE（列已存在时静默跳过）
const MIGRATIONS = [
  `ALTER TABLE resumes ADD COLUMN source_type TEXT DEFAULT 'text'
    CHECK(source_type IN ('text','markdown','html','image'))`,
  `ALTER TABLE resumes ADD COLUMN title TEXT`,
  `ALTER TABLE jobs ADD COLUMN apply_status TEXT DEFAULT 'none'
    CHECK(apply_status IN ('none','applied','interview','rejected','offer','accepted'))`,
  `ALTER TABLE jobs ADD COLUMN source_type TEXT DEFAULT 'text'
    CHECK(source_type IN ('text','markdown','html','image'))`,
  `CREATE TABLE IF NOT EXISTS resume_optimizations (
    id              TEXT PRIMARY KEY,
    resume_id       TEXT NOT NULL,
    optimized_text  TEXT NOT NULL,
    suggestions     TEXT NOT NULL,
    recommended_positions TEXT NOT NULL,
    position_reason TEXT,
    improvement_priority TEXT NOT NULL,
    target_industry TEXT,
    created_at      TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_optimizations_resume ON resume_optimizations(resume_id)`,
  `CREATE TABLE IF NOT EXISTS match_reports (
    id         TEXT PRIMARY KEY,
    resume_id  TEXT NOT NULL,
    job_ids    TEXT NOT NULL,
    report     TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_match_reports_resume ON match_reports(resume_id)`,
  `ALTER TABLE jobs ADD COLUMN updated_at TEXT DEFAULT (datetime('now','localtime'))`,
];

const DEFAULT_CONFIGS = [
  ['deepseek_api_key', '', 'text'],
  ['deepseek_base_url', 'https://api.deepseek.com', 'text'],
  ['app_version', 'V5.2', 'text'],
  ['access_password_hash', '', 'text'],
  ['enable_company_search', 'true', 'boolean'],
  ['enterprise_search_api_key', '', 'text'],
  ['enterprise_search_api_url', '', 'text'],
  ['initial_balance', '0.00', 'number'],
  ['daily_limit', '0', 'number'],
  ['monthly_limit', '0', 'number'],
  ['abnormal_detection', 'true', 'boolean'],
  ['abnormal_threshold_single', '10.00', 'number'],
  ['abnormal_threshold_hourly_growth', '300', 'number'],
  ['price_input_per_1m', '2.0', 'number'],
  ['price_output_per_1m', '8.0', 'number'],
  ['llm_provider', 'deepseek', 'text'],
  ['llm_model', 'deepseek-chat', 'text'],
  ['llm_api_key', '', 'text'],
  ['llm_base_url', '', 'text'],
  ['match_threshold_minimum', '50', 'number'],
  ['auto_open_browser', 'true', 'boolean'],
  ['theme_color', '#E8AEAE', 'text'],
  ['vision_api_key', '', 'text'],
  ['vision_base_url', 'https://ark.cn-beijing.volces.com/api/v3', 'text'],
  ['vision_model', 'doubao-1-5-vision-pro-32k-250115', 'text'],
  ['vision_enabled', 'true', 'boolean'],
];

export function initDatabase() {
  mkdirSync(DATA_DIR, { recursive: true });

  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // 逐条执行建表
  for (const sql of CREATE_TABLES) {
    try {
      db.exec(sql);
    } catch (e) {
      console.error('SQL error:', e.message);
      console.error('SQL was:', sql.slice(0, 200));
      throw e;
    }
  }

  // 执行迁移（列已存在时会抛异常，捕获后静默跳过）
  for (const sql of MIGRATIONS) {
    try {
      db.exec(sql);
    } catch (_) {
      // 列已存在或表已存在，静默跳过
    }
  }

  // 条件迁移：移除 resumes.content_hash 和 jobs.content_hash 的 UNIQUE 约束
  // 使用 includes 而非精确匹配，应对不同缩进/空格
  const tblResumes = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='resumes'").get();
  if (tblResumes && tblResumes.sql && tblResumes.sql.includes('content_hash') && tblResumes.sql.includes('UNIQUE')) {
    db.exec(`CREATE TABLE resumes_new (
      id TEXT PRIMARY KEY, raw_text TEXT NOT NULL, content_hash TEXT NOT NULL,
      title TEXT, parsed_json TEXT, name TEXT, phone TEXT, email TEXT,
      summary TEXT, skills TEXT, experience TEXT, education TEXT,
      source_type TEXT DEFAULT 'text' CHECK(source_type IN ('text','markdown','html','image')),
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending','parsing','parsed','failed')),
      is_deleted INTEGER DEFAULT 0, error_message TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime'))
    )`);
    db.exec(`INSERT INTO resumes_new SELECT
      id, raw_text, content_hash, COALESCE(title, NULL), parsed_json,
      name, phone, email, summary, skills, experience, education,
      COALESCE(source_type, 'text'), status, is_deleted, error_message, created_at, updated_at
      FROM resumes`);
    db.exec('DROP TABLE resumes');
    db.exec('ALTER TABLE resumes_new RENAME TO resumes');
    db.exec('CREATE INDEX IF NOT EXISTS idx_resumes_status ON resumes(status)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_resumes_deleted ON resumes(is_deleted)');
  }

  const tblJobs = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='jobs'").get();
  if (tblJobs && tblJobs.sql && tblJobs.sql.includes('content_hash') && tblJobs.sql.includes('UNIQUE')) {
    db.exec(`CREATE TABLE jobs_new (
      id TEXT PRIMARY KEY, raw_text TEXT NOT NULL, content_hash TEXT NOT NULL,
      company_id TEXT, company_name TEXT, position TEXT,
      is_deleted INTEGER DEFAULT 0, source_type TEXT DEFAULT 'text'
        CHECK(source_type IN ('text','markdown','html','image')),
      apply_status TEXT DEFAULT 'none'
        CHECK(apply_status IN ('none','applied','interview','rejected','offer','accepted')),
      created_at TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL
    )`);
    db.exec(`INSERT INTO jobs_new SELECT
      id, raw_text, content_hash, company_id, company_name, position,
      is_deleted, COALESCE(source_type, 'text'), COALESCE(apply_status, 'none'), created_at
      FROM jobs`);
    db.exec('DROP TABLE jobs');
    db.exec('ALTER TABLE jobs_new RENAME TO jobs');
    db.exec('CREATE INDEX IF NOT EXISTS idx_jobs_deleted ON jobs(is_deleted)');
  }

  // 写入预置配置
  const insertConfig = db.prepare(
    'INSERT OR IGNORE INTO app_config (key, value, value_type) VALUES (?, ?, ?)'
  );
  for (const [key, value, valueType] of DEFAULT_CONFIGS) {
    insertConfig.run(key, value, valueType);
  }

  // 迁移：vision_enabled 默认改为 true（覆盖旧值 false）
  db.prepare("UPDATE app_config SET value = 'true' WHERE key = 'vision_enabled' AND value = 'false'").run();

  return db;
}

export function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDatabase() first.');
  return db;
}

export function closeDatabase() {
  if (db) {
    db.close();
    db = null;
  }
}
