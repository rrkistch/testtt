import type { AppDatabase } from './db.js';
import type { AgentDraft, AssessmentInput, DashboardData } from '../shared/types.js';
import type { MasterDataAdapter } from './mes.js';

export class DomainError extends Error {
  constructor(message: string, public readonly statusCode = 400) {
    super(message);
  }
}

export function createAssessmentTask(
  db: AppDatabase,
  mes: MasterDataAdapter,
  draft: Pick<AgentDraft, 'employeeNo' | 'styleNo' | 'processCode' | 'plannedDate' | 'assessorName' | 'remark'>,
  actor = '企微试验用户',
) {
  const employee = mes.findEmployee(draft.employeeNo);
  if (!employee) throw new DomainError(`找不到工号 ${draft.employeeNo}`);
  if (employee.employmentStatus !== 'active') throw new DomainError('员工当前不在职，不能创建考核任务');

  const process = mes.findStyleProcess(draft.styleNo, draft.processCode);
  if (!process) throw new DomainError(`款号 ${draft.styleNo} 下不存在工序 ${draft.processCode}`);

  const duplicate = db.prepare(`
    SELECT task_no FROM assessment_task
    WHERE employee_id = ? AND style_no = ? AND process_code = ? AND planned_date = ?
      AND status NOT IN ('cancelled', 'void', 'passed', 'failed')
  `).get(employee.id, draft.styleNo, process.processCode, draft.plannedDate) as { task_no: string } | undefined;
  if (duplicate) throw new DomainError(`已存在相同的未完成任务 ${duplicate.task_no}`, 409);

  const now = new Date().toISOString();
  const taskNo = nextTaskNo(db);
  const result = db.prepare(`
    INSERT INTO assessment_task (
      task_no, employee_id, style_no, process_code, process_name, process_type,
      is_key_process, standard_time, standard_time_source, planned_date,
      assessor_name, status, remark, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_assessment', ?, ?, ?, ?)
  `).run(
    taskNo,
    employee.id,
    draft.styleNo,
    process.processCode,
    process.processName,
    process.processType,
    process.isKeyProcess ? 1 : 0,
    process.standardTime,
    process.standardTimeSource,
    draft.plannedDate,
    draft.assessorName || '待分配',
    draft.remark || null,
    actor,
    now,
    now,
  );
  audit(db, 'assessment_task', String(result.lastInsertRowid), 'create', actor, `创建任务 ${taskNo}`);
  return getTask(db, Number(result.lastInsertRowid));
}

export function startTask(db: AppDatabase, taskId: number, actor = '王考核员') {
  const task = requireTask(db, taskId);
  if (task.status !== 'pending_assessment') {
    throw new DomainError('只有待考核任务可以开始');
  }
  updateTaskStatus(db, taskId, 'in_progress');
  audit(db, 'assessment_task', String(taskId), 'start', actor, '开始现场考核');
  return getTask(db, taskId);
}

export function submitAssessmentResult(
  db: AppDatabase,
  taskId: number,
  input: AssessmentInput,
  actor = '王考核员',
) {
  const task = requireTask(db, taskId);
  if (!['in_progress', 'rejected'].includes(String(task.status))) {
    throw new DomainError('只有考核中或已驳回任务可以提交结果');
  }
  if (input.quantity <= 0 || input.totalActualTime <= 0) {
    throw new DomainError('考核数量和总实际工时必须大于 0');
  }

  const unitActualTime = round2(input.totalActualTime / input.quantity);
  const efficiency = round2((Number(task.standard_time) / unitActualTime) * 100);
  if (efficiency > 300) throw new DomainError('效率超过 300%，请核对考核数量和工时');

  const passed = efficiency >= 70 && input.qualityResult === 'qualified';
  if (!passed && !input.failReason?.trim()) {
    throw new DomainError('未通过时必须填写原因');
  }
  const score = Math.min(efficiency, 100);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO assessment_result (
      task_id, assessment_date, quantity, total_actual_time, unit_actual_time,
      quality_result, efficiency, score, pass_status, fail_reason, onsite_comment,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(task_id) DO UPDATE SET
      assessment_date = excluded.assessment_date,
      quantity = excluded.quantity,
      total_actual_time = excluded.total_actual_time,
      unit_actual_time = excluded.unit_actual_time,
      quality_result = excluded.quality_result,
      efficiency = excluded.efficiency,
      score = excluded.score,
      pass_status = excluded.pass_status,
      fail_reason = excluded.fail_reason,
      onsite_comment = excluded.onsite_comment,
      reviewer_name = NULL,
      reviewed_at = NULL,
      review_reason = NULL,
      updated_at = excluded.updated_at
  `).run(
    taskId,
    input.assessmentDate,
    input.quantity,
    input.totalActualTime,
    unitActualTime,
    input.qualityResult,
    efficiency,
    score,
    passed ? 1 : 0,
    input.failReason || null,
    input.onsiteComment || null,
    now,
    now,
  );
  updateTaskStatus(db, taskId, 'pending_review');
  audit(db, 'assessment_result', String(taskId), 'submit', actor, `提交结果，效率 ${efficiency}%`);
  return getTask(db, taskId);
}

export function reviewAssessment(
  db: AppDatabase,
  taskId: number,
  approved: boolean,
  reason: string | undefined,
  actor = '赵审核员',
) {
  const task = requireTask(db, taskId);
  if (task.status !== 'pending_review') throw new DomainError('只有待审核任务可以审核');
  const result = db.prepare('SELECT * FROM assessment_result WHERE task_id = ?').get(taskId) as Record<string, unknown> | undefined;
  if (!result) throw new DomainError('任务缺少考核结果');
  if (!approved && !reason?.trim()) throw new DomainError('驳回时必须填写原因');

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE assessment_result
    SET reviewer_name = ?, reviewed_at = ?, review_reason = ?, updated_at = ?
    WHERE task_id = ?
  `).run(actor, now, reason || null, now, taskId);

  if (!approved) {
    updateTaskStatus(db, taskId, 'rejected');
    audit(db, 'assessment_result', String(taskId), 'reject', actor, reason || '审核驳回');
    return getTask(db, taskId);
  }

  const finalStatus = Number(result.pass_status) === 1 ? 'passed' : 'failed';
  updateTaskStatus(db, taskId, finalStatus);
  audit(db, 'assessment_result', String(taskId), 'approve', actor, `审核通过，结论：${finalStatus}`);
  rebuildEmployeeSkills(db, Number(task.employee_id), `任务 ${String(task.task_no)} 审核通过`);
  return getTask(db, taskId);
}

export function rebuildEmployeeSkills(db: AppDatabase, employeeId: number, reason: string) {
  const rows = db.prepare(`
    SELECT r.id AS result_id, t.process_code, t.process_name, t.is_key_process,
           r.assessment_date, r.efficiency, r.score
    FROM assessment_result r
    JOIN assessment_task t ON t.id = r.task_id
    WHERE t.employee_id = ? AND t.status = 'passed' AND r.pass_status = 1
    ORDER BY r.assessment_date ASC, r.id ASC
  `).all(employeeId) as Array<Record<string, unknown>>;

  const skills = new Map<string, { first: Record<string, unknown>; latest: Record<string, unknown> }>();
  for (const row of rows) {
    const code = String(row.process_code);
    const existing = skills.get(code);
    skills.set(code, { first: existing?.first ?? row, latest: row });
  }

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM employee_skill WHERE employee_id = ?').run(employeeId);
    const insert = db.prepare(`
      INSERT INTO employee_skill (
        employee_id, process_code, process_name, is_key_process, first_passed_at,
        latest_passed_at, latest_efficiency, latest_score, source_result_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const { first, latest } of skills.values()) {
      insert.run(
        employeeId,
        String(latest.process_code),
        String(latest.process_name),
        Number(latest.is_key_process),
        String(first.assessment_date),
        String(latest.assessment_date),
        Number(latest.efficiency),
        Number(latest.score),
        Number(latest.result_id),
      );
    }

    const keyCount = [...skills.values()].filter(({ latest }) => Boolean(latest.is_key_process)).length;
    const skillCount = skills.size;
    const newLevel = calculateLevel(skillCount, keyCount);
    const employee = db.prepare('SELECT current_level FROM employee WHERE id = ?').get(employeeId) as { current_level: string };
    if (employee.current_level !== newLevel) {
      db.prepare(`
        INSERT INTO employee_level_history (
          employee_id, old_level, new_level, valid_skill_count, key_process_count, change_reason, changed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(employeeId, employee.current_level, newLevel, skillCount, keyCount, reason, new Date().toISOString());
    }
    db.prepare('UPDATE employee SET current_level = ?, updated_at = ? WHERE id = ?')
      .run(newLevel, new Date().toISOString(), employeeId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function calculateLevel(skillCount: number, keyProcessCount: number) {
  if (skillCount >= 5 && keyProcessCount >= 2) return '3A';
  if (skillCount >= 4 && keyProcessCount >= 1) return '2A';
  if (skillCount >= 3) return '1A';
  return '未定级';
}

export function listTasks(db: AppDatabase) {
  const rows = db.prepare(`
    SELECT t.*, e.employee_no, e.employee_name, e.department, e.workshop,
           r.assessment_date, r.quantity, r.total_actual_time, r.unit_actual_time,
           r.quality_result, r.efficiency, r.score, r.pass_status, r.fail_reason,
           r.onsite_comment, r.reviewer_name, r.reviewed_at, r.review_reason
    FROM assessment_task t
    JOIN employee e ON e.id = t.employee_id
    LEFT JOIN assessment_result r ON r.task_id = t.id
    ORDER BY t.created_at DESC, t.id DESC
  `).all() as Array<Record<string, unknown>>;
  return rows.map(mapTask);
}

export function getTask(db: AppDatabase, taskId: number) {
  const task = listTasks(db).find((item) => item.id === taskId);
  if (!task) throw new DomainError('任务不存在', 404);
  return task;
}

export function listEmployees(db: AppDatabase) {
  const rows = db.prepare(`
    SELECT e.*,
           COUNT(s.id) AS skill_count,
           COALESCE(SUM(s.is_key_process), 0) AS key_process_count,
           MAX(s.latest_passed_at) AS latest_assessment_date
    FROM employee e
    LEFT JOIN employee_skill s ON s.employee_id = e.id
    GROUP BY e.id
    ORDER BY e.employee_no
  `).all() as Array<Record<string, unknown>>;
  return rows.map(mapEmployeeSummary);
}

export function getEmployeeDetail(db: AppDatabase, employeeId: number) {
  const employee = listEmployees(db).find((item) => item.id === employeeId);
  if (!employee) throw new DomainError('员工不存在', 404);
  const skills = db.prepare(`
    SELECT process_code, process_name, is_key_process, first_passed_at,
           latest_passed_at, latest_efficiency, latest_score
    FROM employee_skill WHERE employee_id = ? ORDER BY is_key_process DESC, process_code
  `).all(employeeId) as Array<Record<string, unknown>>;
  const history = db.prepare(`
    SELECT old_level, new_level, valid_skill_count, key_process_count, change_reason, changed_at
    FROM employee_level_history WHERE employee_id = ? ORDER BY changed_at DESC
  `).all(employeeId) as Array<Record<string, unknown>>;
  return {
    ...employee,
    skills: skills.map((row) => ({
      processCode: String(row.process_code),
      processName: String(row.process_name),
      isKeyProcess: Boolean(row.is_key_process),
      firstPassedAt: String(row.first_passed_at),
      latestPassedAt: String(row.latest_passed_at),
      latestEfficiency: Number(row.latest_efficiency),
      latestScore: Number(row.latest_score),
    })),
    levelHistory: history.map((row) => ({
      oldLevel: String(row.old_level),
      newLevel: String(row.new_level),
      validSkillCount: Number(row.valid_skill_count),
      keyProcessCount: Number(row.key_process_count),
      changeReason: String(row.change_reason),
      changedAt: String(row.changed_at),
    })),
  };
}

export function getDashboard(db: AppDatabase): DashboardData {
  const employees = listEmployees(db);
  const tasks = listTasks(db);
  const reviewed = tasks.filter((task) => ['passed', 'failed'].includes(String(task.status)) && task.result);
  const passed = reviewed.filter((task) => task.status === 'passed');
  const efficiencies = reviewed.map((task) => Number(task.result?.efficiency ?? 0));
  const levelCount = (level: string) => employees.filter((employee) => employee.currentLevel === level).length;
  const processCoverage = db.prepare(`
    SELECT s.process_code, s.process_name, s.is_key_process,
           COUNT(DISTINCT s.employee_id) AS mastered_count,
           ROUND(AVG(s.latest_efficiency), 2) AS average_efficiency
    FROM employee_skill s
    GROUP BY s.process_code, s.process_name, s.is_key_process
    ORDER BY s.is_key_process DESC, mastered_count DESC
  `).all() as Array<Record<string, unknown>>;

  return {
    metrics: {
      employeeCount: employees.length,
      gradedCount: employees.filter((employee) => employee.currentLevel !== '未定级').length,
      ungradedCount: levelCount('未定级'),
      level1A: levelCount('1A'),
      level2A: levelCount('2A'),
      level3A: levelCount('3A'),
      pendingAssessment: tasks.filter((task) => ['pending_assessment', 'in_progress', 'rejected'].includes(String(task.status))).length,
      pendingReview: tasks.filter((task) => task.status === 'pending_review').length,
      passRate: reviewed.length ? round2((passed.length / reviewed.length) * 100) : 0,
      averageEfficiency: efficiencies.length ? round2(efficiencies.reduce((sum, value) => sum + value, 0) / efficiencies.length) : 0,
    },
    levelDistribution: ['未定级', '1A', '2A', '3A'].map((level) => ({ level, count: levelCount(level) })),
    processCoverage: processCoverage.map((row) => ({
      processCode: String(row.process_code),
      processName: String(row.process_name),
      isKeyProcess: Boolean(row.is_key_process),
      masteredCount: Number(row.mastered_count),
      averageEfficiency: Number(row.average_efficiency),
    })),
  };
}

export function getAuditLogs(db: AppDatabase) {
  return db.prepare('SELECT * FROM audit_log ORDER BY created_at DESC, id DESC LIMIT 50').all();
}

function requireTask(db: AppDatabase, taskId: number) {
  const row = db.prepare('SELECT * FROM assessment_task WHERE id = ?').get(taskId) as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('任务不存在', 404);
  return row;
}

function updateTaskStatus(db: AppDatabase, taskId: number, status: string) {
  db.prepare('UPDATE assessment_task SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, new Date().toISOString(), taskId);
}

function audit(db: AppDatabase, entityType: string, entityId: string, action: string, actor: string, detail: string) {
  db.prepare(`
    INSERT INTO audit_log (entity_type, entity_id, action, actor, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(entityType, entityId, action, actor, detail, new Date().toISOString());
}

function nextTaskNo(db: AppDatabase) {
  const today = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const row = db.prepare("SELECT COUNT(*) AS count FROM assessment_task WHERE task_no LIKE ?")
    .get(`TASK-${today}-%`) as { count: number };
  return `TASK-${today}-${String(row.count + 1).padStart(3, '0')}`;
}

function mapTask(row: Record<string, unknown>) {
  const hasResult = row.assessment_date !== null && row.assessment_date !== undefined;
  return {
    id: Number(row.id),
    taskNo: String(row.task_no),
    employeeId: Number(row.employee_id),
    employeeNo: String(row.employee_no),
    employeeName: String(row.employee_name),
    department: String(row.department),
    workshop: String(row.workshop),
    styleNo: String(row.style_no),
    processCode: String(row.process_code),
    processName: String(row.process_name),
    processType: String(row.process_type),
    isKeyProcess: Boolean(row.is_key_process),
    standardTime: Number(row.standard_time),
    standardTimeSource: String(row.standard_time_source),
    plannedDate: String(row.planned_date),
    assessorName: String(row.assessor_name),
    status: String(row.status),
    remark: row.remark ? String(row.remark) : '',
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    result: hasResult ? {
      assessmentDate: String(row.assessment_date),
      quantity: Number(row.quantity),
      totalActualTime: Number(row.total_actual_time),
      unitActualTime: Number(row.unit_actual_time),
      qualityResult: String(row.quality_result),
      efficiency: Number(row.efficiency),
      score: Number(row.score),
      passStatus: Boolean(row.pass_status),
      failReason: row.fail_reason ? String(row.fail_reason) : '',
      onsiteComment: row.onsite_comment ? String(row.onsite_comment) : '',
      reviewerName: row.reviewer_name ? String(row.reviewer_name) : '',
      reviewedAt: row.reviewed_at ? String(row.reviewed_at) : '',
      reviewReason: row.review_reason ? String(row.review_reason) : '',
    } : null,
  };
}

function mapEmployeeSummary(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    employeeNo: String(row.employee_no),
    employeeName: String(row.employee_name),
    department: String(row.department),
    workshop: String(row.workshop),
    position: String(row.position),
    employmentStatus: String(row.employment_status),
    currentLevel: String(row.current_level),
    skillCount: Number(row.skill_count),
    keyProcessCount: Number(row.key_process_count),
    latestAssessmentDate: row.latest_assessment_date ? String(row.latest_assessment_date) : '',
  };
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
