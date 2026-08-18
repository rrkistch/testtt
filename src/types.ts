export interface TaskResult {
  assessmentDate: string;
  quantity: number;
  totalActualTime: number;
  unitActualTime: number;
  qualityResult: string;
  efficiency: number;
  score: number;
  passStatus: boolean;
  failReason: string;
  onsiteComment: string;
  reviewerName: string;
  reviewedAt: string;
  reviewReason: string;
}

export interface Task {
  id: number;
  taskNo: string;
  employeeId: number;
  employeeNo: string;
  employeeName: string;
  department: string;
  workshop: string;
  styleNo: string;
  processCode: string;
  processName: string;
  processType: string;
  isKeyProcess: boolean;
  standardTime: number;
  standardTimeSource: string;
  plannedDate: string;
  assessorName: string;
  status: string;
  remark: string;
  createdBy: string;
  createdAt: string;
  result: TaskResult | null;
}

export interface EmployeeSummary {
  id: number;
  employeeNo: string;
  employeeName: string;
  department: string;
  workshop: string;
  position: string;
  employmentStatus: string;
  currentLevel: string;
  skillCount: number;
  keyProcessCount: number;
  latestAssessmentDate: string;
}

export interface EmployeeDetail extends EmployeeSummary {
  skills: Array<{
    processCode: string;
    processName: string;
    isKeyProcess: boolean;
    firstPassedAt: string;
    latestPassedAt: string;
    latestEfficiency: number;
    latestScore: number;
  }>;
  levelHistory: Array<{
    oldLevel: string;
    newLevel: string;
    validSkillCount: number;
    keyProcessCount: number;
    changeReason: string;
    changedAt: string;
  }>;
}

export interface Dashboard {
  metrics: {
    employeeCount: number;
    gradedCount: number;
    ungradedCount: number;
    level1A: number;
    level2A: number;
    level3A: number;
    pendingAssessment: number;
    pendingReview: number;
    passRate: number;
    averageEfficiency: number;
  };
  levelDistribution: Array<{ level: string; count: number }>;
  processCoverage: Array<{
    processCode: string;
    processName: string;
    isKeyProcess: boolean;
    masteredCount: number;
    averageEfficiency: number;
  }>;
}

export interface AgentDraft {
  employeeNo: string;
  employeeName: string;
  department: string;
  workshop: string;
  styleNo: string;
  processCode: string;
  processName: string;
  processType: string;
  isKeyProcess: boolean;
  standardTime: number;
  standardTimeSource: string;
  plannedDate: string;
  assessorName?: string;
  remark?: string;
}

export interface ImportPreview {
  type: 'employees' | 'assessments';
  fileName: string;
  headers: string[];
  rowCount: number;
  validCount: number;
  errors: Array<{ row: number; field?: string; message: string }>;
  sample: Array<Record<string, unknown>>;
}

export interface ImportResult {
  type: 'employees' | 'assessments';
  fileName: string;
  imported: number;
  skipped: number;
  errors: Array<{ row: number; field?: string; message: string }>;
  affectedEmployees: number;
  message: string;
}

export type AgentResponse =
  | { kind: 'clarification' | 'error' | 'answer'; message: string; employeeId?: number }
  | { kind: 'draft'; message: string; draft: AgentDraft };
