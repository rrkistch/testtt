export type TaskStatus =
  | 'pending_assessment'
  | 'in_progress'
  | 'pending_review'
  | 'passed'
  | 'failed'
  | 'rejected'
  | 'cancelled'
  | 'void';

export interface AgentDraftInput {
  employeeNo: string;
  styleNo: string;
  processCode: string;
  plannedDate: string;
  assessorName?: string;
  remark?: string;
}

export interface AgentDraft extends AgentDraftInput {
  employeeName: string;
  department: string;
  workshop: string;
  processName: string;
  processType: string;
  isKeyProcess: boolean;
  standardTime: number;
  standardTimeSource: string;
}

export interface AssessmentInput {
  assessmentDate: string;
  quantity: number;
  totalActualTime: number;
  qualityResult: 'qualified' | 'unqualified';
  onsiteComment?: string;
  failReason?: string;
}

export interface DashboardData {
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
