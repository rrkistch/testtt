import type { AppDatabase } from './db.js';

export interface MesEmployee {
  id: number;
  employeeNo: string;
  employeeName: string;
  department: string;
  workshop: string;
  position: string;
  employmentStatus: string;
}

export interface MesProcess {
  processCode: string;
  processName: string;
  processType: string;
  isKeyProcess: boolean;
  standardTime: number;
  standardTimeSource: string;
  styleName: string;
}

export interface MasterDataAdapter {
  findEmployee(employeeNo: string): MesEmployee | null;
  findStyleProcess(styleNo: string, processCodeOrName: string): MesProcess | null;
  matchProcessFromText(styleNo: string, text: string): MesProcess | null;
}

export class LocalDataAdapter implements MasterDataAdapter {
  constructor(private readonly db: AppDatabase) {}

  findEmployee(employeeNo: string): MesEmployee | null {
    const row = this.db.prepare(`
      SELECT id, employee_no, employee_name, department, workshop, position, employment_status
      FROM employee WHERE employee_no = ?
    `).get(employeeNo) as Record<string, unknown> | undefined;
    return row ? mapEmployee(row) : null;
  }

  findStyleProcess(styleNo: string, processCodeOrName: string): MesProcess | null {
    const row = this.db.prepare(`
      SELECT p.process_code, p.process_name, p.process_type, p.is_key_process,
             sp.standard_time, sp.style_name
      FROM style_process sp
      JOIN process p ON p.process_code = sp.process_code
      WHERE sp.style_no = ? AND (p.process_code = ? OR p.process_name = ?)
    `).get(styleNo, processCodeOrName.toUpperCase(), processCodeOrName) as Record<string, unknown> | undefined;
    return row ? mapProcess(row) : null;
  }

  matchProcessFromText(styleNo: string, text: string): MesProcess | null {
    const rows = this.db.prepare(`
      SELECT p.process_code, p.process_name, p.process_type, p.is_key_process,
             sp.standard_time, sp.style_name
      FROM style_process sp
      JOIN process p ON p.process_code = sp.process_code
      WHERE sp.style_no = ?
      ORDER BY length(p.process_name) DESC
    `).all(styleNo) as Array<Record<string, unknown>>;

    const aliases: Record<string, string[]> = {
      OP001: ['平车侧缝', '平车', '侧缝'],
      OP002: ['上袖', '袖子'],
      OP003: ['装领', '领子'],
      OP004: ['开袋', '口袋'],
      OP005: ['上拉链', '拉链'],
    };

    const match = rows.find((row) => {
      const code = String(row.process_code);
      return [code, ...(aliases[code] ?? []), String(row.process_name)].some((term) => text.includes(term));
    });
    return match ? mapProcess(match) : null;
  }
}

export { LocalDataAdapter as MockMesAdapter };

function mapEmployee(row: Record<string, unknown>): MesEmployee {
  return {
    id: Number(row.id),
    employeeNo: String(row.employee_no),
    employeeName: String(row.employee_name),
    department: String(row.department),
    workshop: String(row.workshop),
    position: String(row.position),
    employmentStatus: String(row.employment_status),
  };
}

function mapProcess(row: Record<string, unknown>): MesProcess {
  return {
    processCode: String(row.process_code),
    processName: String(row.process_name),
    processType: String(row.process_type),
    isKeyProcess: Boolean(row.is_key_process),
    standardTime: Number(row.standard_time),
    standardTimeSource: 'Excel 主数据',
    styleName: String(row.style_name),
  };
}
