import * as XLSX from 'xlsx';
import type { AppDatabase } from './db.js';
import { DomainError, rebuildEmployeeSkills } from './domain.js';

export type ImportType = 'employees' | 'assessments';

export interface ImportError {
  row: number;
  field?: string;
  message: string;
}

export interface ImportPreview {
  type: ImportType;
  fileName: string;
  headers: string[];
  rowCount: number;
  validCount: number;
  errors: ImportError[];
  sample: Array<Record<string, unknown>>;
}

interface ParsedRow {
  rowNumber: number;
  values: Record<string, unknown>;
}

export function previewWorkbook(db: AppDatabase, buffer: Buffer, type: ImportType, fileName: string): ImportPreview {
  const parsed = parseWorkbook(db, buffer, type);
  return {
    type,
    fileName,
    headers: parsed.headers,
    rowCount: parsed.rows.length,
    validCount: parsed.validRows.length,
    errors: parsed.errors,
    sample: parsed.rows.slice(0, 5).map((row) => row.values),
  };
}

export function executeWorkbook(
  db: AppDatabase,
  buffer: Buffer,
  type: ImportType,
  fileName: string,
  actor = 'Excel 导入用户',
) {
  const parsed = parseWorkbook(db, buffer, type);
  if (!parsed.validRows.length) {
    throw new DomainError(`没有可导入的数据，发现 ${parsed.errors.length} 行错误`);
  }

  const now = new Date().toISOString();
  let imported = 0;
  let skipped = 0;
  const affectedEmployees = new Set<number>();

  db.exec('BEGIN');
  try {
    if (type === 'employees') {
      const upsert = db.prepare(`
        INSERT INTO employee (
          employee_no, employee_name, department, workshop, position, employment_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(employee_no) DO UPDATE SET
          employee_name = excluded.employee_name,
          department = excluded.department,
          workshop = excluded.workshop,
          position = excluded.position,
          employment_status = excluded.employment_status,
          updated_at = excluded.updated_at
      `);
      for (const row of parsed.validRows) {
        const value = row.values;
        upsert.run(
          String(value.employeeNo),
          String(value.employeeName),
          String(value.department || '未分配'),
          String(value.workshop || '未分配'),
          String(value.position || '未填写'),
          String(value.employmentStatus || 'active'),
          now,
        );
        const employee = db.prepare('SELECT id FROM employee WHERE employee_no = ?').get(String(value.employeeNo)) as { id: number };
        affectedEmployees.add(employee.id);
        imported += 1;
      }
    } else {
      for (const row of parsed.validRows) {
        const value = row.values;
        const employee = db.prepare('SELECT id FROM employee WHERE employee_no = ?').get(String(value.employeeNo)) as { id: number } | undefined;
        if (!employee) {
          skipped += 1;
          continue;
        }

        const existingTask = value.taskNo
          ? db.prepare('SELECT id FROM assessment_task WHERE task_no = ?').get(String(value.taskNo))
          : db.prepare(`
              SELECT id FROM assessment_task
              WHERE employee_id = ? AND style_no = ? AND process_code = ? AND planned_date = ?
                AND status NOT IN ('cancelled', 'void')
            `).get(employee.id, String(value.styleNo), String(value.processCode), String(value.plannedDate));
        if (existingTask) {
          skipped += 1;
          continue;
        }

        ensureProcess(db, value);
        ensureStyleProcess(db, value);
        const taskNo = String(value.taskNo || `IMP-${value.employeeNo}-${value.styleNo}-${value.processCode}-${value.plannedDate}`);
        const resultData = buildResult(value);
        const status = resultData
          ? (value.reviewStatus === 'pending_review' ? 'pending_review' : resultData.passStatus ? 'passed' : 'failed')
          : 'pending_assessment';
        const taskResult = db.prepare(`
          INSERT INTO assessment_task (
            task_no, employee_id, style_no, process_code, process_name, process_type,
            is_key_process, standard_time, standard_time_source, planned_date,
            assessor_name, status, remark, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Excel 导入', ?, ?, ?, ?, ?, ?, ?)
        `).run(
          taskNo,
          employee.id,
          String(value.styleNo),
          String(value.processCode),
          String(value.processName),
          String(value.processType),
          value.isKeyProcess ? 1 : 0,
          Number(value.standardTime),
          String(value.plannedDate),
          String(value.assessorName || 'Excel 导入'),
          status,
          String(value.remark || `来自 ${fileName} 第 ${row.rowNumber} 行`),
          actor,
          now,
          now,
        );

        if (resultData) {
          db.prepare(`
            INSERT INTO assessment_result (
              task_id, assessment_date, quantity, total_actual_time, unit_actual_time,
              time_unit, quality_result, efficiency, score, pass_status, fail_reason,
              onsite_comment, reviewer_name, reviewed_at, review_reason, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            Number(taskResult.lastInsertRowid),
            resultData.assessmentDate,
            resultData.quantity,
            resultData.totalActualTime,
            resultData.unitActualTime,
            resultData.timeUnit,
            resultData.qualityResult,
            resultData.efficiency,
            resultData.score,
            resultData.passStatus ? 1 : 0,
            resultData.failReason,
            resultData.onsiteComment,
            resultData.reviewerName,
            resultData.reviewedAt,
            resultData.reviewReason,
            now,
            now,
          );
        }
        affectedEmployees.add(employee.id);
        imported += 1;
      }
    }
    db.prepare(`
      INSERT INTO audit_log (entity_type, entity_id, action, actor, detail, created_at)
      VALUES ('excel_import', ?, ?, ?, ?, ?)
    `).run(fileName, type, actor, `导入 ${imported} 行，跳过 ${skipped} 行，错误 ${parsed.errors.length} 行`, now);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  if (type === 'assessments') {
    for (const employeeId of affectedEmployees) {
      rebuildEmployeeSkills(db, employeeId, `Excel 导入 ${fileName}`);
    }
  }

  return {
    type,
    fileName,
    imported,
    skipped,
    errors: parsed.errors,
    affectedEmployees: affectedEmployees.size,
    message: type === 'employees'
      ? `员工名单导入完成，新增或更新 ${imported} 行`
      : `考核任务导入完成，导入 ${imported} 行，已自动更新 ${affectedEmployees.size} 名员工技能档案`,
  };
}

export function createTemplate(type: ImportType) {
  const rows = type === 'employees'
    ? [{ 工号: '10090', 姓名: '王五', 部门: '车缝部', 车间: '一车间', 岗位: '缝纫工', 在职状态: '在职' }]
    : [{
        任务编号: 'TASK-IMPORT-001', 工号: '10090', 姓名: '王五', 款号: '12345', 工序代码: 'OP001',
        工序名称: '平车侧缝', 工序性质: '普通工序', 是否重点工序: '否', 标准工时: 10,
        计划考核日期: '2026-08-20', 实际考核日期: '2026-08-20', 考核数量: 10,
        总实际工时: 120, 工时单位: '分钟', 质量结果: '合格', 是否通过: '通过', 审核人: '赵审核员',
      }];
  const sheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, type === 'employees' ? '员工名单' : '考核任务');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function parseWorkbook(db: AppDatabase, buffer: Buffer, type: ImportType) {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  } catch {
    throw new DomainError('无法读取 Excel 文件，请上传有效的 xlsx 或 xls 文件');
  }
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) throw new DomainError('Excel 文件没有可读取的工作表');
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
  const headers = rawRows.length ? Object.keys(rawRows[0]) : [];
  const rows = rawRows.map((raw, index) => ({ rowNumber: index + 2, values: raw }));
  const errors: ImportError[] = [];
  const validRows: ParsedRow[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const result = type === 'employees' ? normalizeEmployee(row.values) : normalizeAssessment(db, row.values);
    const rowErrors = result.errors;
    const values = result.values as Record<string, unknown>;
    const key = values.employeeNo
      ? type === 'employees'
        ? `${type}:${values.employeeNo}`
        : `${type}:${values.employeeNo}:${values.taskNo || `${values.styleNo}:${values.processCode}:${values.plannedDate}`}`
      : '';
    if (key && seen.has(key)) rowErrors.push({ row: row.rowNumber, field: '任务编号/工号', message: '文件内存在重复记录' });
    if (key) seen.add(key);
    errors.push(...rowErrors.map((error) => ({ ...error, row: row.rowNumber })));
    if (!rowErrors.length) validRows.push({ rowNumber: row.rowNumber, values: result.values });
  }

  return { headers, rows, validRows, errors };
}

function normalizeEmployee(row: Record<string, unknown>) {
  const employeeNo = text(get(row, ['工号', '员工工号', 'employee_no', 'employeeNo']));
  const employeeName = text(get(row, ['姓名', '员工姓名', 'employee_name', 'employeeName']));
  const errors: ImportError[] = [];
  if (!employeeNo) errors.push({ row: 0, field: '工号', message: '缺少工号' });
  if (!employeeName) errors.push({ row: 0, field: '姓名', message: '缺少姓名' });
  const rawStatus = text(get(row, ['在职状态', '员工状态', 'employment_status', 'status']));
  return {
    errors,
    values: {
      employeeNo,
      employeeName,
      department: text(get(row, ['部门', 'department'])) || '未分配',
      workshop: text(get(row, ['车间', 'workshop'])) || '未分配',
      position: text(get(row, ['岗位', '职位', 'position'])) || '未填写',
      employmentStatus: ['离职', '停用', 'inactive', '离开'].includes(rawStatus.toLowerCase()) ? 'inactive' : 'active',
    },
  };
}

function normalizeAssessment(db: AppDatabase, row: Record<string, unknown>) {
  const employeeNo = text(get(row, ['工号', '员工工号', 'employee_no', 'employeeNo']));
  const processCode = text(get(row, ['工序代码', '工序编码', 'process_code', 'processCode'])).toUpperCase();
  const processName = text(get(row, ['工序名称', '工序', 'process_name', 'processName']));
  const styleNo = text(get(row, ['款号', '款式号', 'style_no', 'styleNo'])) || '未指定';
  const plannedDate = dateValue(get(row, ['计划考核日期', '计划日期', 'planned_date', 'plannedDate']))
    || dateValue(get(row, ['实际考核日期', '考核日期', 'assessment_date', 'assessmentDate']));
  const assessmentDate = dateValue(get(row, ['实际考核日期', '考核日期', 'assessment_date', 'assessmentDate']));
  const quantity = numberValue(get(row, ['考核数量', '考核件数', '数量', 'assessment_quantity', 'quantity']));
  const totalActualTime = numberValue(get(row, ['总实际工时', '实际工时', 'total_actual_time', 'totalActualTime']));
  const unitActualTime = numberValue(get(row, ['单件实际工时', 'unit_actual_time', 'unitActualTime']));
  const process = processCode ? db.prepare('SELECT process_name, process_type, is_key_process, default_standard_time FROM process WHERE process_code = ?').get(processCode) as Record<string, unknown> | undefined : undefined;
  const standardTime = numberValue(get(row, ['标准工时', 'standard_time', 'standardTime'])) || Number(process?.default_standard_time || 0);
  const hasResult = Boolean(assessmentDate || quantity || totalActualTime || unitActualTime || get(row, ['效率', 'efficiency']) || get(row, ['是否通过', '考核结果', 'pass_status', 'passStatus']));
  const errors: ImportError[] = [];
  if (!employeeNo) errors.push({ row: 0, field: '工号', message: '缺少工号' });
  if (employeeNo && !db.prepare('SELECT id FROM employee WHERE employee_no = ?').get(employeeNo)) {
    errors.push({ row: 0, field: '工号', message: `员工 ${employeeNo} 不存在，请先导入员工名单` });
  }
  if (!processCode) errors.push({ row: 0, field: '工序代码', message: '缺少工序代码' });
  if (!processName && !process?.process_name) errors.push({ row: 0, field: '工序名称', message: '缺少工序名称' });
  if (!plannedDate) errors.push({ row: 0, field: '计划考核日期', message: '缺少计划日期' });
  if (!standardTime || standardTime <= 0) errors.push({ row: 0, field: '标准工时', message: '缺少有效标准工时' });
  if (hasResult && (!assessmentDate || !quantity || quantity <= 0)) errors.push({ row: 0, field: '考核数量/日期', message: '有考核结果时必须提供考核日期和大于 0 的数量' });
  if (hasResult && !totalActualTime && !unitActualTime && !numberValue(get(row, ['效率', 'efficiency']))) errors.push({ row: 0, field: '实际工时', message: '有考核结果时必须提供实际工时或效率' });
  const rawStatus = text(get(row, ['任务状态', 'task_status', 'taskStatus']));
  return {
    errors,
    values: {
      taskNo: text(get(row, ['任务编号', '任务号', 'task_no', 'taskNo'])),
      employeeNo,
      styleNo,
      processCode,
      processName: processName || String(process?.process_name || ''),
      processType: text(get(row, ['工序性质', 'process_type', 'processType'])) || String(process?.process_type || '普通工序'),
      isKeyProcess: booleanValue(get(row, ['是否重点工序', '重点工序', 'is_key_process', 'isKeyProcess'])) || Boolean(process?.is_key_process),
      standardTime,
      plannedDate,
      assessmentDate,
      quantity,
      totalActualTime,
      unitActualTime,
      timeUnit: text(get(row, ['工时单位', 'time_unit', 'timeUnit'])) || 'minute',
      qualityResult: qualityValue(get(row, ['质量结果', '质量', 'quality_result', 'qualityResult'])),
      efficiency: numberValue(get(row, ['效率', 'efficiency'])),
      score: numberValue(get(row, ['得分', 'score'])),
      passStatus: passValue(get(row, ['是否通过', '考核结果', '通过状态', 'pass_status', 'passStatus'])),
      passStatusExplicit: get(row, ['是否通过', '考核结果', '通过状态', 'pass_status', 'passStatus']) !== '',
      failReason: text(get(row, ['不通过原因', 'fail_reason', 'failReason'])),
      onsiteComment: text(get(row, ['现场评价', '评价', 'onsite_comment', 'onsiteComment'])),
      assessorName: text(get(row, ['考核人员', '考核人', 'assessor_name', 'assessorName'])),
      reviewerName: text(get(row, ['审核人员', '审核人', 'reviewer_name', 'reviewerName'])),
      reviewedAt: dateValue(get(row, ['审核时间', 'reviewed_at', 'reviewedAt'])),
      reviewReason: text(get(row, ['审核意见', 'review_reason', 'reviewReason'])),
      remark: text(get(row, ['备注', 'remark'])),
      reviewStatus: ['待审核', 'pending_review'].includes(rawStatus) ? 'pending_review' : '',
    },
  };
}

function buildResult(value: Record<string, any>) {
  if (!value.assessmentDate && !value.quantity && !value.totalActualTime && !value.efficiency) return null;
  const quantity = Number(value.quantity || 0);
  const totalActualTimeInput = Number(value.totalActualTime || 0);
  const unitActualTimeInput = Number(value.unitActualTime || 0);
  const providedEfficiency = Number(value.efficiency || 0);
  const unitActualTime = unitActualTimeInput || (quantity && totalActualTimeInput ? totalActualTimeInput / quantity : providedEfficiency ? Number(value.standardTime) / (providedEfficiency / 100) : 0);
  const totalActualTime = totalActualTimeInput || unitActualTime * quantity;
  const efficiency = providedEfficiency || (unitActualTime ? (Number(value.standardTime) / unitActualTime) * 100 : 0);
  const passStatus = value.passStatusExplicit ? Boolean(value.passStatus) : efficiency >= 70 && value.qualityResult === 'qualified';
  return {
    assessmentDate: value.assessmentDate,
    quantity,
    totalActualTime: totalActualTime || unitActualTime * quantity,
    unitActualTime,
    timeUnit: value.timeUnit,
    qualityResult: value.qualityResult,
    efficiency: round2(efficiency),
    score: round2(value.score || Math.min(efficiency, 100)),
    passStatus,
    failReason: value.failReason || (passStatus ? '' : 'Excel 导入结果未通过'),
    onsiteComment: value.onsiteComment || '',
    reviewerName: value.reviewerName || 'Excel 导入审核',
    reviewedAt: value.reviewedAt || new Date().toISOString(),
    reviewReason: value.reviewReason || '历史考核记录导入',
  };
}

function ensureProcess(db: AppDatabase, value: Record<string, any>) {
  db.prepare(`
    INSERT INTO process (process_code, process_name, process_type, is_key_process, default_standard_time)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(process_code) DO UPDATE SET
      process_name = excluded.process_name,
      process_type = excluded.process_type,
      is_key_process = excluded.is_key_process,
      default_standard_time = excluded.default_standard_time
  `).run(value.processCode, value.processName, value.processType, value.isKeyProcess ? 1 : 0, value.standardTime);
}

function ensureStyleProcess(db: AppDatabase, value: Record<string, any>) {
  db.prepare(`
    INSERT INTO style_process (style_no, style_name, process_code, standard_time)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(style_no, process_code) DO UPDATE SET standard_time = excluded.standard_time
  `).run(value.styleNo, value.styleNo, value.processCode, value.standardTime);
}

function get(row: Record<string, unknown>, aliases: string[]) {
  const entries = Object.entries(row);
  const normalized = new Map(entries.map(([key, value]) => [normalizeKey(key), value]));
  for (const alias of aliases) {
    const value = normalized.get(normalizeKey(alias));
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function normalizeKey(value: string) {
  return value.toLowerCase().replace(/[\s_\-]/g, '');
}

function text(value: unknown) {
  return String(value ?? '').trim();
}

function numberValue(value: unknown) {
  if (typeof value === 'number') return value;
  const normalized = text(value).replace(/[% ,]/g, '');
  if (!normalized) return 0;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function booleanValue(value: unknown) {
  return ['是', '有', '重点', 'true', '1', 'yes', 'y'].includes(text(value).toLowerCase());
}

function passValue(value: unknown) {
  return ['通过', '合格', '已通过', '是', 'true', '1', 'passed', 'pass'].includes(text(value).toLowerCase());
}

function qualityValue(value: unknown) {
  return ['不合格', '不通过', 'ng', 'unqualified', 'fail'].includes(text(value).toLowerCase()) ? 'unqualified' : 'qualified';
}

function dateValue(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
  }
  const raw = text(value);
  if (!raw) return '';
  const matched = raw.match(/(20\d{2})[\-/年.](\d{1,2})[\-/月.](\d{1,2})日?/);
  if (matched) return `${matched[1]}-${String(Number(matched[2])).padStart(2, '0')}-${String(Number(matched[3])).padStart(2, '0')}`;
  return '';
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
