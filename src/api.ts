import type { AgentDraft, AgentResponse, Dashboard, EmployeeDetail, EmployeeSummary, ImportPreview, ImportResult, Task } from './types';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = options?.body instanceof FormData
    ? options.headers
    : { 'Content-Type': 'application/json', ...options?.headers };
  const response = await fetch(path, {
    ...options,
    headers,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || '请求失败');
  return body as T;
}

export const api = {
  dashboard: () => request<Dashboard>('/api/dashboard'),
  tasks: () => request<Task[]>('/api/tasks'),
  employees: () => request<EmployeeSummary[]>('/api/employees'),
  employee: (id: number) => request<EmployeeDetail>(`/api/employees/${id}`),
  agentMessage: (message: string) => request<AgentResponse>('/api/agent/messages', {
    method: 'POST',
    body: JSON.stringify({ message }),
  }),
  confirmDraft: (draft: AgentDraft) => request<Task>('/api/agent/confirm', {
    method: 'POST',
    body: JSON.stringify(draft),
  }),
  startTask: (id: number) => request<Task>(`/api/tasks/${id}/start`, { method: 'POST', body: '{}' }),
  submitResult: (id: number, payload: {
    assessmentDate: string;
    quantity: number;
    totalActualTime: number;
    qualityResult: 'qualified' | 'unqualified';
    onsiteComment?: string;
    failReason?: string;
  }) => request<Task>(`/api/tasks/${id}/results`, { method: 'POST', body: JSON.stringify(payload) }),
  reviewTask: (id: number, approved: boolean, reason?: string) => request<Task>(`/api/tasks/${id}/review`, {
    method: 'POST',
    body: JSON.stringify({ approved, reason }),
  }),
  importPreview: (file: File, type: 'employees' | 'assessments') => {
    const form = new FormData();
    form.append('type', type);
    form.append('file', file);
    return request<ImportPreview>('/api/imports/preview', { method: 'POST', body: form, headers: {} });
  },
  importExecute: (file: File, type: 'employees' | 'assessments') => {
    const form = new FormData();
    form.append('type', type);
    form.append('file', file);
    return request<ImportResult>('/api/imports/execute', { method: 'POST', body: form, headers: {} });
  },
  templateUrl: (type: 'employees' | 'assessments') => `/api/imports/template/${type}`,
};
