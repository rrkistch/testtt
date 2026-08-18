import { ClipboardList, Database, FileUp, LayoutDashboard, LoaderCircle, Menu, RefreshCw, ShieldCheck, Sparkles, UsersRound, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { ImportView } from './components/ImportView';
import { Overview } from './components/Overview';
import { SkillsView } from './components/SkillsView';
import { TasksView } from './components/TasksView';
import type { Dashboard, EmployeeSummary, Task } from './types';

type View = 'overview' | 'tasks' | 'skills' | 'import';

const viewMeta: Record<View, { title: string; subtitle: string }> = {
  overview: { title: '考核工作台', subtitle: '多能工考核与技能评级总览' },
  tasks: { title: '考核任务', subtitle: '现场录入、结果审核与任务追踪' },
  skills: { title: '员工技能库', subtitle: '有效技能、重点工序与等级记录' },
  import: { title: 'Excel 数据导入', subtitle: '导入员工名单和考核记录，自动更新技能库' },
};

export function App() {
  const [view, setView] = useState<View>('overview');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [employees, setEmployees] = useState<EmployeeSummary[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const [dashboardData, taskData, employeeData] = await Promise.all([
        api.dashboard(), api.tasks(), api.employees(),
      ]);
      setDashboard(dashboardData);
      setTasks(taskData);
      setEmployees(employeeData);
    } catch (err) {
      setError(err instanceof Error ? err.message : '数据加载失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  function openTask(id: number) {
    setSelectedTaskId(id);
    setView('tasks');
  }

  function openEmployee(id: number) {
    setSelectedEmployeeId(id);
    setView('skills');
  }

  if (loading) {
    return <div className="app-loading"><div className="brand-mark"><Sparkles /></div><LoaderCircle className="spin" /><span>正在载入工作台</span></div>;
  }

  if (error || !dashboard) {
    return <div className="app-error"><XCircle /><h1>工作台连接失败</h1><p>{error || '无法读取数据'}</p><button className="primary-button" onClick={() => loadData()}><RefreshCw />重新连接</button></div>;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Sparkles size={20} /></span>
          <span><strong>多能工</strong><small>考核与技能库</small></span>
        </div>
        <nav>
          <NavButton view="overview" active={view === 'overview'} onClick={setView} icon={<LayoutDashboard />} label="工作台" />
          <NavButton view="tasks" active={view === 'tasks'} onClick={setView} icon={<ClipboardList />} label="考核任务" count={dashboard.metrics.pendingAssessment + dashboard.metrics.pendingReview} />
          <NavButton view="skills" active={view === 'skills'} onClick={setView} icon={<UsersRound />} label="员工技能库" />
          <NavButton view="import" active={view === 'import'} onClick={setView} icon={<FileUp />} label="Excel 导入" />
        </nav>
        <div className="sidebar-footer">
          <div className="system-state"><Database size={16} /><span><strong>Excel 本地数据</strong><small>无需 MES</small></span><i /></div>
          <div className="sidebar-user"><span>赵</span><div><strong>赵审核员</strong><small>审核人员</small></div></div>
        </div>
      </aside>

      <main className="main-shell">
        <header className="topbar">
          <div className="mobile-brand"><Menu size={20} /><strong>多能工考核</strong></div>
          <div className="page-heading"><h1>{viewMeta[view].title}</h1><p>{viewMeta[view].subtitle}</p></div>
          <div className="topbar-actions">
            <span className="environment-chip"><ShieldCheck size={15} />试验环境</span>
            <button className="icon-button" onClick={() => loadData(true)} aria-label="刷新数据" title="刷新数据"><RefreshCw size={18} className={refreshing ? 'spin' : ''} /></button>
            <div className="topbar-user"><span>赵</span><div><strong>赵审核员</strong><small>审核人员</small></div></div>
          </div>
        </header>

        <div className="page-content">
          {view === 'overview' && <Overview dashboard={dashboard} tasks={tasks} onRefresh={() => loadData(true)} onOpenTask={openTask} onEmployeeOpen={openEmployee} />}
          {view === 'tasks' && <TasksView tasks={tasks} selectedId={selectedTaskId} onSelect={setSelectedTaskId} onRefresh={() => loadData(true)} />}
          {view === 'skills' && <SkillsView employees={employees} selectedId={selectedEmployeeId} onSelect={setSelectedEmployeeId} />}
          {view === 'import' && <ImportView employeeCount={employees.length} onRefresh={() => loadData(true)} onOpenSkills={() => setView('skills')} />}
        </div>
      </main>

      <nav className="mobile-nav">
        <NavButton view="overview" active={view === 'overview'} onClick={setView} icon={<LayoutDashboard />} label="工作台" />
        <NavButton view="tasks" active={view === 'tasks'} onClick={setView} icon={<ClipboardList />} label="任务" count={dashboard.metrics.pendingAssessment + dashboard.metrics.pendingReview} />
        <NavButton view="skills" active={view === 'skills'} onClick={setView} icon={<UsersRound />} label="技能库" />
        <NavButton view="import" active={view === 'import'} onClick={setView} icon={<FileUp />} label="导入" />
      </nav>
    </div>
  );
}

function NavButton({ view, active, onClick, icon, label, count }: {
  view: View;
  active: boolean;
  onClick: (view: View) => void;
  icon: React.ReactNode;
  label: string;
  count?: number;
}) {
  return <button className={active ? 'active' : ''} onClick={() => onClick(view)}>{icon}<span>{label}</span>{Boolean(count) && <b>{count}</b>}</button>;
}
