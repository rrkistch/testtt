import { AlertCircle, ArrowRight, CalendarDays, ClipboardCheck, Clock3, KeyRound, TrendingUp, UsersRound } from 'lucide-react';
import { AgentPanel } from './AgentPanel';
import type { Dashboard, Task } from '../types';
import { formatDate, statusMeta } from '../ui';

export function Overview({ dashboard, tasks, onRefresh, onOpenTask, onEmployeeOpen }: {
  dashboard: Dashboard;
  tasks: Task[];
  onRefresh: () => Promise<void>;
  onOpenTask: (taskId: number) => void;
  onEmployeeOpen: (employeeId: number) => void;
}) {
  const queue = tasks.filter((task) => ['pending_assessment', 'in_progress', 'pending_review', 'rejected'].includes(task.status)).slice(0, 5);
  const maxCoverage = Math.max(1, ...dashboard.processCoverage.map((item) => item.masteredCount));

  return (
    <div className="overview-stack">
      <section className="metric-grid" aria-label="考核概览">
        <Metric icon={<UsersRound />} label="员工总数" value={dashboard.metrics.employeeCount} meta={`${dashboard.metrics.gradedCount} 人已定级`} tone="forest" />
        <Metric icon={<ClipboardCheck />} label="待考核" value={dashboard.metrics.pendingAssessment} meta="含进行中与驳回" tone="amber" />
        <Metric icon={<Clock3 />} label="待审核" value={dashboard.metrics.pendingReview} meta="需要审核人员处理" tone="violet" />
        <Metric icon={<TrendingUp />} label="通过率" value={`${dashboard.metrics.passRate}%`} meta={`平均效率 ${dashboard.metrics.averageEfficiency}%`} tone="blue" />
      </section>

      <div className="overview-primary">
        <AgentPanel onTaskCreated={onRefresh} onEmployeeOpen={onEmployeeOpen} />
        <section className="queue-panel">
          <header className="panel-header">
            <div className="panel-title-group">
              <span className="icon-box amber"><CalendarDays size={18} /></span>
              <div><h2>当前待办</h2><p>{queue.length} 项需要处理</p></div>
            </div>
          </header>
          <div className="queue-list">
            {queue.length === 0 ? (
              <div className="empty-state"><ClipboardCheck size={24} /><p>当前没有待办任务</p></div>
            ) : queue.map((task) => {
              const status = statusMeta[task.status];
              return (
                <button className="queue-item" key={task.id} onClick={() => onOpenTask(task.id)}>
                  <span className="date-block"><strong>{formatDate(task.plannedDate).replace(/[^0-9]/g, '')}</strong><small>计划</small></span>
                  <span className="queue-copy">
                    <strong>{task.employeeName} · {task.processName}</strong>
                    <small>{task.taskNo} · {task.workshop}</small>
                  </span>
                  <span className={`status-badge ${status?.tone || 'gray'}`}>{status?.label || task.status}</span>
                  <ArrowRight size={16} />
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <div className="overview-secondary">
        <section className="coverage-panel">
          <header className="panel-header">
            <div className="panel-title-group">
              <span className="icon-box blue"><KeyRound size={18} /></span>
              <div><h2>工序技能覆盖</h2><p>按当前有效技能统计</p></div>
            </div>
          </header>
          <div className="coverage-list">
            {dashboard.processCoverage.map((item) => (
              <div className="coverage-row" key={item.processCode}>
                <div className="coverage-name">
                  <strong>{item.processName}</strong>
                  <small>{item.processCode}{item.isKeyProcess ? ' · 重点' : ''}</small>
                </div>
                <div className="coverage-track"><span style={{ width: `${Math.max(8, item.masteredCount / maxCoverage * 100)}%` }} /></div>
                <strong className="coverage-count">{item.masteredCount} 人</strong>
                <span className="efficiency-value">{item.averageEfficiency}%</span>
              </div>
            ))}
          </div>
        </section>
        <section className="rule-panel">
          <div className="rule-heading"><AlertCircle size={18} /><span>试验规则</span></div>
          <strong>效率 ≥ 70% 且质量合格</strong>
          <p>得分暂按效率计算，最高 100 分。重点工序和等级门槛使用需求文档建议值。</p>
          <div className="level-strip">
            {dashboard.levelDistribution.map((item) => (
              <div key={item.level}><span>{item.level}</span><strong>{item.count}</strong></div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function Metric({ icon, label, value, meta, tone }: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  meta: string;
  tone: string;
}) {
  return (
    <article className="metric-item">
      <span className={`metric-icon ${tone}`}>{icon}</span>
      <div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><small>{meta}</small></div>
    </article>
  );
}
