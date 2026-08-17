export const statusMeta: Record<string, { label: string; tone: string }> = {
  pending_assessment: { label: '待考核', tone: 'amber' },
  in_progress: { label: '考核中', tone: 'blue' },
  pending_review: { label: '待审核', tone: 'violet' },
  passed: { label: '已通过', tone: 'green' },
  failed: { label: '未通过', tone: 'red' },
  rejected: { label: '已驳回', tone: 'red' },
  cancelled: { label: '已取消', tone: 'gray' },
  void: { label: '已作废', tone: 'gray' },
};

export function formatDate(value?: string) {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(date);
}

export function formatDateTime(value?: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(value));
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}
