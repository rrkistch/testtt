import { ArrowLeft, CheckCircle2, ClipboardPenLine, Clock3, KeyRound, Play, ShieldCheck, UserRound, X, XCircle } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Task } from '../types';
import { formatDate, formatDateTime, statusMeta, today } from '../ui';

export function TasksView({ tasks, selectedId, onSelect, onRefresh }: {
  tasks: Task[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  onRefresh: () => Promise<void>;
}) {
  const selected = useMemo(() => tasks.find((task) => task.id === selectedId) ?? null, [tasks, selectedId]);
  const [filter, setFilter] = useState<'all' | 'todo' | 'done'>('all');
  const visibleTasks = useMemo(() => {
    if (filter === 'todo') return tasks.filter((task) => ['pending_assessment', 'in_progress', 'pending_review', 'rejected'].includes(task.status));
    if (filter === 'done') return tasks.filter((task) => ['passed', 'failed', 'cancelled', 'void'].includes(task.status));
    return tasks;
  }, [filter, tasks]);
  const [modal, setModal] = useState<'result' | 'reject' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!selectedId && tasks.length) onSelect(tasks[0].id);
  }, [selectedId, tasks, onSelect]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    if (!selected) return;
    await run(() => api.reviewTask(selected.id, true));
  }

  return (
    <div className={`tasks-layout ${selected ? 'has-selection' : ''}`}>
      <section className="task-list-panel">
        <div className="task-list-header">
          <div><h2>考核任务</h2><p>显示 {visibleTasks.length} / {tasks.length} 条记录</p></div>
          <div className="filter-pills">
            <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>全部</button>
            <button className={filter === 'todo' ? 'active' : ''} onClick={() => setFilter('todo')}>待办</button>
            <button className={filter === 'done' ? 'active' : ''} onClick={() => setFilter('done')}>已完成</button>
          </div>
        </div>
        <div className="task-table-wrap">
          <table className="task-table">
            <thead><tr><th>任务 / 员工</th><th>工序</th><th>计划日期</th><th>状态</th></tr></thead>
            <tbody>
              {visibleTasks.map((task) => {
                const status = statusMeta[task.status];
                return (
                  <tr key={task.id} className={selectedId === task.id ? 'selected' : ''} onClick={() => onSelect(task.id)}>
                    <td><strong>{task.employeeName} <span>{task.employeeNo}</span></strong><small>{task.taskNo}</small></td>
                    <td><strong>{task.processName}</strong><small>{task.styleNo} · {task.processCode}</small></td>
                    <td>{formatDate(task.plannedDate)}</td>
                    <td><span className={`status-badge ${status?.tone || 'gray'}`}>{status?.label || task.status}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <aside className="task-detail">
          <header className="detail-header">
            <button className="mobile-back" onClick={() => onSelect(null)} aria-label="返回任务列表"><ArrowLeft size={19} /></button>
            <div><span className="eyebrow">{selected.taskNo}</span><h2>{selected.employeeName} · {selected.processName}</h2></div>
            <button className="icon-button" onClick={() => onSelect(null)} aria-label="关闭详情"><X size={18} /></button>
          </header>

          {error && <div className="inline-error"><XCircle size={16} />{error}</div>}

          <section className="detail-section">
            <h3>任务信息</h3>
            <dl className="detail-grid">
              <Info label="员工" value={`${selected.employeeName} · ${selected.employeeNo}`} icon={<UserRound />} />
              <Info label="组织" value={`${selected.department} / ${selected.workshop}`} />
              <Info label="款号" value={selected.styleNo} />
              <Info label="工序" value={`${selected.processName} · ${selected.processCode}`} icon={selected.isKeyProcess ? <KeyRound /> : undefined} />
              <Info label="标准工时" value={`${selected.standardTime} 分钟`} />
              <Info label="计划日期" value={selected.plannedDate} />
              <Info label="考核人员" value={selected.assessorName} />
              <Info label="数据来源" value={selected.standardTimeSource} />
            </dl>
          </section>

          {selected.result && (
            <section className="detail-section result-section">
              <h3>考核结果</h3>
              <div className="result-hero">
                <div><span>效率</span><strong>{selected.result.efficiency}%</strong></div>
                <div><span>得分</span><strong>{selected.result.score}</strong></div>
                <div><span>质量</span><strong>{selected.result.qualityResult === 'qualified' ? '合格' : '不合格'}</strong></div>
              </div>
              <dl className="detail-grid compact-grid">
                <Info label="考核日期" value={selected.result.assessmentDate} />
                <Info label="考核数量" value={`${selected.result.quantity} 件`} />
                <Info label="总实际工时" value={`${selected.result.totalActualTime} 分钟`} />
                <Info label="单件实际工时" value={`${selected.result.unitActualTime} 分钟`} />
                {selected.result.onsiteComment && <Info label="现场评价" value={selected.result.onsiteComment} />}
                {selected.result.reviewReason && <Info label="审核意见" value={selected.result.reviewReason} />}
              </dl>
            </section>
          )}

          <section className="timeline-section">
            <h3>处理进度</h3>
            <div className="mini-timeline">
              <div className="done"><CheckCircle2 /><span><strong>任务已创建</strong><small>{formatDateTime(selected.createdAt)}</small></span></div>
              <div className={selected.result ? 'done' : ''}><ClipboardPenLine /><span><strong>现场考核</strong><small>{selected.result ? formatDate(selected.result.assessmentDate) : '等待录入'}</small></span></div>
              <div className={['passed', 'failed'].includes(selected.status) ? 'done' : ''}><ShieldCheck /><span><strong>结果审核</strong><small>{selected.result?.reviewedAt ? formatDateTime(selected.result.reviewedAt) : '等待审核'}</small></span></div>
            </div>
          </section>

          <div className="detail-actions">
            {selected.status === 'pending_assessment' && <button className="primary-button" disabled={busy} onClick={() => run(() => api.startTask(selected.id))}><Play size={17} />开始考核</button>}
            {['in_progress', 'rejected'].includes(selected.status) && <button className="primary-button" disabled={busy} onClick={() => setModal('result')}><ClipboardPenLine size={17} />录入结果</button>}
            {selected.status === 'pending_review' && <>
              <button className="danger-button" disabled={busy} onClick={() => setModal('reject')}><XCircle size={17} />驳回</button>
              <button className="primary-button" disabled={busy} onClick={approve}><ShieldCheck size={17} />审核通过</button>
            </>}
            {['passed', 'failed'].includes(selected.status) && <span className="completed-note"><CheckCircle2 size={17} />流程已完成</span>}
          </div>
        </aside>
      )}

      {modal === 'result' && selected && <ResultModal task={selected} busy={busy} onClose={() => setModal(null)} onSubmit={async (payload) => {
        await run(() => api.submitResult(selected.id, payload));
        setModal(null);
      }} />}
      {modal === 'reject' && selected && <RejectModal busy={busy} onClose={() => setModal(null)} onSubmit={async (reason) => {
        await run(() => api.reviewTask(selected.id, false, reason));
        setModal(null);
      }} />}
    </div>
  );
}

function Info({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return <div><dt>{label}</dt><dd>{icon}{value}</dd></div>;
}

function ResultModal({ task, busy, onClose, onSubmit }: {
  task: Task;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: { assessmentDate: string; quantity: number; totalActualTime: number; qualityResult: 'qualified' | 'unqualified'; onsiteComment?: string; failReason?: string }) => Promise<void>;
}) {
  const [quantity, setQuantity] = useState(10);
  const [totalTime, setTotalTime] = useState(Math.round(task.standardTime * 12.5 * 10) / 10);
  const [quality, setQuality] = useState<'qualified' | 'unqualified'>('qualified');
  const [comment, setComment] = useState('');
  const [failReason, setFailReason] = useState('');
  const estimatedEfficiency = quantity > 0 && totalTime > 0 ? Math.round(task.standardTime / (totalTime / quantity) * 10000) / 100 : 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await onSubmit({ assessmentDate: today(), quantity, totalActualTime: totalTime, qualityResult: quality, onsiteComment: comment, failReason });
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <header><div><span className="eyebrow">{task.taskNo}</span><h2>录入考核结果</h2></div><button type="button" className="icon-button" onClick={onClose}><X /></button></header>
        <div className="calculation-preview"><Clock3 size={20} /><div><span>预计效率</span><strong>{estimatedEfficiency}%</strong></div><small>标准 {task.standardTime} 分钟 / 单件 {quantity ? Math.round(totalTime / quantity * 100) / 100 : 0} 分钟</small></div>
        <div className="form-grid">
          <label><span>考核日期</span><input type="date" value={today()} readOnly /></label>
          <label><span>考核数量</span><input type="number" min="1" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} /></label>
          <label><span>总实际工时（分钟）</span><input type="number" min="0.01" step="0.01" value={totalTime} onChange={(event) => setTotalTime(Number(event.target.value))} /></label>
          <fieldset><legend>质量结果</legend><div className="segmented"><button type="button" className={quality === 'qualified' ? 'active' : ''} onClick={() => setQuality('qualified')}>合格</button><button type="button" className={quality === 'unqualified' ? 'active danger' : ''} onClick={() => setQuality('unqualified')}>不合格</button></div></fieldset>
          <label className="full"><span>现场评价</span><textarea value={comment} onChange={(event) => setComment(event.target.value)} placeholder="记录动作稳定性、质量表现等" /></label>
          {(quality === 'unqualified' || estimatedEfficiency < 70) && <label className="full"><span>未通过原因</span><textarea required value={failReason} onChange={(event) => setFailReason(event.target.value)} /></label>}
        </div>
        <footer><button type="button" className="secondary-button" onClick={onClose}>取消</button><button className="primary-button" disabled={busy}><ClipboardPenLine size={17} />提交审核</button></footer>
      </form>
    </div>
  );
}

function RejectModal({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="modal small-modal" onSubmit={async (event) => { event.preventDefault(); await onSubmit(reason); }}>
        <header><div><span className="eyebrow">审核处理</span><h2>驳回考核结果</h2></div><button type="button" className="icon-button" onClick={onClose}><X /></button></header>
        <label className="standalone-label"><span>驳回原因</span><textarea required autoFocus value={reason} onChange={(event) => setReason(event.target.value)} placeholder="说明需要重新核对或补充的内容" /></label>
        <footer><button type="button" className="secondary-button" onClick={onClose}>取消</button><button className="danger-button" disabled={busy || !reason.trim()}>确认驳回</button></footer>
      </form>
    </div>
  );
}
