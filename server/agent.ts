import type { AgentDraft } from '../shared/types.js';
import type { AppDatabase } from './db.js';
import type { MasterDataAdapter } from './mes.js';
import { getEmployeeDetail } from './domain.js';

export type AgentResponse =
  | { kind: 'clarification'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'answer'; message: string; employeeId?: number }
  | { kind: 'draft'; message: string; draft: AgentDraft };

export function handleAgentMessage(db: AppDatabase, mes: MasterDataAdapter, message: string): AgentResponse {
  const text = message.trim();
  if (!text) return { kind: 'clarification', message: '请描述要创建的考核任务，或输入工号查询技能等级。' };

  const employeeNo = extractEmployeeNo(text, db);
  const isQuery = /(等级|技能|通过工序|掌握工序|什么级)/.test(text) && /(查询|当前|多少|哪些|什么|？|\?)/.test(text);
  if (isQuery) {
    if (!employeeNo) return { kind: 'clarification', message: '请补充要查询的员工工号。' };
    const employee = mes.findEmployee(employeeNo);
    if (!employee) return { kind: 'error', message: `员工库中找不到工号 ${employeeNo}。请先导入员工名单。` };
    const detail = getEmployeeDetail(db, employee.id);
    const processNames = detail.skills.map((skill) => skill.processName).join('、') || '暂无';
    return {
      kind: 'answer',
      employeeId: employee.id,
      message: `${detail.employeeName}（${detail.employeeNo}）当前等级为 ${detail.currentLevel}，已掌握 ${detail.skillCount} 个有效工序，其中 ${detail.keyProcessCount} 个重点工序。已掌握：${processNames}。`,
    };
  }

  if (!employeeNo) return { kind: 'clarification', message: '请补充员工工号，例如“工号 10086”。' };
  const employee = mes.findEmployee(employeeNo);
  if (!employee) return { kind: 'error', message: `员工库中找不到工号 ${employeeNo}，请先导入员工名单。` };

  const styleNo = extractValue(text, /款号\s*[:：]?\s*([A-Za-z0-9-]+)/i);
  if (!styleNo) return { kind: 'clarification', message: `已找到 ${employee.employeeName}，请补充款号。` };

  const explicitCode = extractValue(text, /(?:工序代码|代码)\s*[:：]?\s*([A-Za-z]{1,5}\d+)/i)
    || text.match(/\b(OP\d{3,})\b/i)?.[1];
  const process = explicitCode
    ? mes.findStyleProcess(styleNo, explicitCode.toUpperCase())
    : mes.matchProcessFromText(styleNo, text);
  if (!process) return { kind: 'clarification', message: `已找到员工和款号，请补充有效的工序代码或工序名称。` };

  const plannedDate = extractDate(text);
  if (!plannedDate) return { kind: 'clarification', message: `已识别 ${process.processName}，请补充计划考核日期。` };

  const assessorName = extractValue(text, /考核(?:人|人员)\s*[:：]?\s*([\u4e00-\u9fa5]{2,8})/);
  const draft: AgentDraft = {
    employeeNo,
    employeeName: employee.employeeName,
    department: employee.department,
    workshop: employee.workshop,
    styleNo,
    processCode: process.processCode,
    processName: process.processName,
    processType: process.processType,
    isKeyProcess: process.isKeyProcess,
    standardTime: process.standardTime,
    standardTimeSource: process.standardTimeSource,
    plannedDate,
    assessorName: assessorName || '王考核员',
    remark: '由试验 Agent 创建',
  };

  return {
    kind: 'draft',
    message: '基础数据已从 Excel 本地主数据补全。请确认后创建考核任务。',
    draft,
  };
}

function extractEmployeeNo(text: string, db: AppDatabase) {
  const explicit = extractValue(text, /工号\s*[:：]?\s*(\d{4,})/);
  if (explicit) return explicit;
  const rows = db.prepare('SELECT employee_no FROM employee').all() as Array<{ employee_no: string }>;
  return rows.find((row) => text.includes(row.employee_no))?.employee_no;
}

function extractValue(text: string, pattern: RegExp) {
  return text.match(pattern)?.[1]?.trim();
}

function extractDate(text: string) {
  const iso = text.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/)?.slice(1).map(Number);
  if (iso?.length === 3) {
    const [year, month, day] = iso;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const md = text.match(/(\d{1,2})月(\d{1,2})日/)?.slice(1).map(Number);
  if (md?.length === 2) {
    const now = new Date();
    return `${now.getFullYear()}-${String(md[0]).padStart(2, '0')}-${String(md[1]).padStart(2, '0')}`;
  }
  if (text.includes('明天')) return addDays(new Date(), 1);
  if (text.includes('后天')) return addDays(new Date(), 2);
  const weekdayMatch = text.match(/(?:本周|下周)?([一二三四五六日天])/);
  if (weekdayMatch) {
    const target = '日一二三四五六'.indexOf(weekdayMatch[1] === '天' ? '日' : weekdayMatch[1]);
    const today = new Date();
    let days = (target - today.getDay() + 7) % 7;
    if (text.includes('下周')) days += days === 0 ? 7 : 7;
    if (days === 0 && !text.includes('本周')) days = 7;
    return addDays(today, days);
  }
  return null;
}

function addDays(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result.toISOString().slice(0, 10);
}
