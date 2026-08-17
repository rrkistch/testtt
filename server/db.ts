import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type AppDatabase = DatabaseSync;

export function createDatabase(filename: string): AppDatabase {
  if (filename !== ':memory:') {
    mkdirSync(dirname(filename), { recursive: true });
  }

  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  initializeSchema(db);
  seedDemoData(db);
  return db;
}

function initializeSchema(db: AppDatabase) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS employee (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_no TEXT NOT NULL UNIQUE,
      employee_name TEXT NOT NULL,
      department TEXT NOT NULL,
      workshop TEXT NOT NULL,
      position TEXT NOT NULL,
      employment_status TEXT NOT NULL DEFAULT 'active',
      current_level TEXT NOT NULL DEFAULT '未定级',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS process (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      process_code TEXT NOT NULL UNIQUE,
      process_name TEXT NOT NULL,
      process_type TEXT NOT NULL,
      is_key_process INTEGER NOT NULL DEFAULT 0,
      default_standard_time REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS style_process (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      style_no TEXT NOT NULL,
      style_name TEXT NOT NULL,
      process_code TEXT NOT NULL REFERENCES process(process_code),
      standard_time REAL NOT NULL,
      UNIQUE(style_no, process_code)
    );

    CREATE TABLE IF NOT EXISTS assessment_task (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_no TEXT NOT NULL UNIQUE,
      employee_id INTEGER NOT NULL REFERENCES employee(id),
      style_no TEXT NOT NULL,
      process_code TEXT NOT NULL,
      process_name TEXT NOT NULL,
      process_type TEXT NOT NULL,
      is_key_process INTEGER NOT NULL,
      standard_time REAL NOT NULL,
      standard_time_source TEXT NOT NULL,
      planned_date TEXT NOT NULL,
      assessor_name TEXT NOT NULL,
      status TEXT NOT NULL,
      remark TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assessment_result (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL UNIQUE REFERENCES assessment_task(id),
      assessment_date TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      total_actual_time REAL NOT NULL,
      unit_actual_time REAL NOT NULL,
      time_unit TEXT NOT NULL DEFAULT 'minute',
      quality_result TEXT NOT NULL,
      efficiency REAL NOT NULL,
      score REAL NOT NULL,
      pass_status INTEGER NOT NULL,
      fail_reason TEXT,
      onsite_comment TEXT,
      reviewer_name TEXT,
      reviewed_at TEXT,
      review_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employee_skill (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employee(id),
      process_code TEXT NOT NULL,
      process_name TEXT NOT NULL,
      is_key_process INTEGER NOT NULL,
      first_passed_at TEXT NOT NULL,
      latest_passed_at TEXT NOT NULL,
      latest_efficiency REAL NOT NULL,
      latest_score REAL NOT NULL,
      source_result_id INTEGER NOT NULL REFERENCES assessment_result(id),
      UNIQUE(employee_id, process_code)
    );

    CREATE TABLE IF NOT EXISTS employee_level_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employee(id),
      old_level TEXT NOT NULL,
      new_level TEXT NOT NULL,
      valid_skill_count INTEGER NOT NULL,
      key_process_count INTEGER NOT NULL,
      change_reason TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_task_status ON assessment_task(status);
    CREATE INDEX IF NOT EXISTS idx_task_employee ON assessment_task(employee_id);
    CREATE INDEX IF NOT EXISTS idx_skill_employee ON employee_skill(employee_id);
  `);
}

function seedDemoData(db: AppDatabase) {
  const row = db.prepare('SELECT COUNT(*) AS count FROM employee').get() as { count: number };
  if (row.count > 0) return;

  const now = new Date().toISOString();
  const insertEmployee = db.prepare(`
    INSERT INTO employee (employee_no, employee_name, department, workshop, position, current_level, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertEmployee.run('10086', '张三', '车缝部', '一车间', '缝纫工', '1A', now);
  insertEmployee.run('10087', '李梅', '车缝部', '一车间', '缝纫工', '未定级', now);
  insertEmployee.run('10088', '周杰', '整烫部', '二车间', '整烫工', '未定级', now);
  insertEmployee.run('10089', '陈芳', '车缝部', '二车间', '缝纫工', '未定级', now);

  const insertProcess = db.prepare(`
    INSERT INTO process (process_code, process_name, process_type, is_key_process, default_standard_time)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertProcess.run('OP001', '平车侧缝', '普通工序', 0, 10);
  insertProcess.run('OP002', '上袖', '普通工序', 0, 8);
  insertProcess.run('OP003', '装领', '普通工序', 0, 9);
  insertProcess.run('OP004', '开袋', '重点工序', 1, 12);
  insertProcess.run('OP005', '上拉链', '重点工序', 1, 11);

  const insertStyleProcess = db.prepare(`
    INSERT INTO style_process (style_no, style_name, process_code, standard_time)
    VALUES (?, ?, ?, ?)
  `);
  for (const item of [
    ['12345', '春季工装夹克', 'OP001', 10],
    ['12345', '春季工装夹克', 'OP002', 8],
    ['12345', '春季工装夹克', 'OP003', 9],
    ['12345', '春季工装夹克', 'OP004', 12],
    ['12345', '春季工装夹克', 'OP005', 11],
    ['67890', '轻量通勤衬衫', 'OP001', 8.5],
    ['67890', '轻量通勤衬衫', 'OP002', 7.5],
    ['67890', '轻量通勤衬衫', 'OP003', 8],
  ] as const) {
    insertStyleProcess.run(...item);
  }

  seedPassedAssessment(db, 1, 'OP001', '平车侧缝', 0, 10, 11.5, '2025-03-03', 'TASK-DEMO-001');
  seedPassedAssessment(db, 1, 'OP002', '上袖', 0, 8, 10.5, '2025-03-10', 'TASK-DEMO-002');
  seedPassedAssessment(db, 1, 'OP003', '装领', 0, 9, 11.8, '2025-03-17', 'TASK-DEMO-003');
}

function seedPassedAssessment(
  db: AppDatabase,
  employeeId: number,
  processCode: string,
  processName: string,
  isKeyProcess: number,
  standardTime: number,
  unitActualTime: number,
  date: string,
  taskNo: string,
) {
  const efficiency = round2((standardTime / unitActualTime) * 100);
  const now = new Date().toISOString();
  const taskResult = db.prepare(`
    INSERT INTO assessment_task (
      task_no, employee_id, style_no, process_code, process_name, process_type,
      is_key_process, standard_time, standard_time_source, planned_date,
      assessor_name, status, created_by, created_at, updated_at
    ) VALUES (?, ?, '12345', ?, ?, '普通工序', ?, ?, '款号+工序（模拟 MES）', ?, '王考核员', 'passed', '演示种子', ?, ?)
  `).run(taskNo, employeeId, processCode, processName, isKeyProcess, standardTime, date, now, now);

  const result = db.prepare(`
    INSERT INTO assessment_result (
      task_id, assessment_date, quantity, total_actual_time, unit_actual_time,
      quality_result, efficiency, score, pass_status, reviewer_name, reviewed_at,
      created_at, updated_at
    ) VALUES (?, ?, 10, ?, ?, 'qualified', ?, ?, 1, '赵审核员', ?, ?, ?)
  `).run(Number(taskResult.lastInsertRowid), date, unitActualTime * 10, unitActualTime, efficiency, efficiency, now, now, now);

  db.prepare(`
    INSERT INTO employee_skill (
      employee_id, process_code, process_name, is_key_process, first_passed_at,
      latest_passed_at, latest_efficiency, latest_score, source_result_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(employeeId, processCode, processName, isKeyProcess, date, date, efficiency, efficiency, Number(result.lastInsertRowid));
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
