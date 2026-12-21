-- 小测成绩（教师端）与家长端共享 Cloudflare D1 数据库结构
-- 后端接口在初始化时会自动执行 CREATE TABLE IF NOT EXISTS，
-- 并通过 PRAGMA table_info(students) / PRAGMA table_info(quizzes) / PRAGMA table_info(scores) 自动 ALTER TABLE 补充缺失字段。
-- 约定：所有 lock_until、created_at、updated_at 统一使用 Unix 毫秒时间戳（Date.now()）。

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  parent_code_hash TEXT,
  parent_code_salt TEXT,
  qr_token_hash TEXT,
  qr_token_enc TEXT,
  code_version INTEGER DEFAULT 1,
  parent_enabled INTEGER DEFAULT 1,
  failed_attempts INTEGER DEFAULT 0,
  lock_until INTEGER,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS quizzes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  quiz_date TEXT NOT NULL,
  max_score REAL NOT NULL DEFAULT 100,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  quiz_id INTEGER NOT NULL,
  score REAL,
  cell_color TEXT,
  updated_at INTEGER,
  UNIQUE(student_id, quiz_id)
);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  failed_attempts INTEGER DEFAULT 0,
  lock_until INTEGER,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at INTEGER
);
