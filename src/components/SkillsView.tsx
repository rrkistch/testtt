import { Award, CalendarClock, ChevronRight, KeyRound, Search, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { EmployeeDetail, EmployeeSummary } from '../types';
import { formatDate, formatDateTime } from '../ui';

export function SkillsView({ employees, selectedId, onSelect }: {
  employees: EmployeeSummary[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<EmployeeDetail | null>(null);
  const filtered = useMemo(() => employees.filter((employee) =>
    `${employee.employeeNo}${employee.employeeName}${employee.department}${employee.workshop}`.includes(query.trim()),
  ), [employees, query]);

  useEffect(() => {
    const id = selectedId ?? employees[0]?.id;
    if (!id) return;
    api.employee(id).then(setDetail).catch(() => setDetail(null));
  }, [selectedId, employees]);

  return (
    <div className="skills-layout">
      <section className="employee-list-panel">
        <header className="employee-list-header"><div><h2>员工技能库</h2><p>{employees.length} 名员工</p></div></header>
        <label className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索工号、姓名或组织" /></label>
        <div className="employee-list">
          {filtered.map((employee) => (
            <button key={employee.id} className={detail?.id === employee.id ? 'active' : ''} onClick={() => onSelect(employee.id)}>
              <span className="employee-avatar">{employee.employeeName.slice(-1)}</span>
              <span className="employee-copy"><strong>{employee.employeeName} <small>{employee.employeeNo}</small></strong><small>{employee.department} · {employee.workshop}</small></span>
              <span className={`level-badge level-${employee.currentLevel}`}>{employee.currentLevel}</span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      </section>

      <section className="skill-detail-panel">
        {detail ? <>
          <header className="profile-header">
            <div className="profile-avatar"><UserRound /></div>
            <div><span className="eyebrow">{detail.employeeNo} · {detail.position}</span><h2>{detail.employeeName}</h2><p>{detail.department} / {detail.workshop}</p></div>
            <div className="profile-level"><span>当前等级</span><strong>{detail.currentLevel}</strong></div>
          </header>

          <div className="skill-summary">
            <div><Award /><span><strong>{detail.skillCount}</strong>有效工序</span></div>
            <div><KeyRound /><span><strong>{detail.keyProcessCount}</strong>重点工序</span></div>
            <div><CalendarClock /><span><strong>{formatDate(detail.latestAssessmentDate)}</strong>最近考核</span></div>
          </div>

          <section className="profile-section">
            <div className="section-heading"><h3>已掌握工序</h3><span>{detail.skills.length} 项</span></div>
            {detail.skills.length ? (
              <div className="skill-table-wrap"><table className="skill-table"><thead><tr><th>工序</th><th>性质</th><th>效率</th><th>最近通过</th></tr></thead><tbody>
                {detail.skills.map((skill) => <tr key={skill.processCode}>
                  <td><strong>{skill.processName}</strong><small>{skill.processCode}</small></td>
                  <td>{skill.isKeyProcess ? <span className="key-tag"><KeyRound size={13} />重点</span> : '普通'}</td>
                  <td><strong className="efficiency-good">{skill.latestEfficiency}%</strong></td>
                  <td>{formatDate(skill.latestPassedAt)}</td>
                </tr>)}
              </tbody></table></div>
            ) : <div className="empty-state"><Award size={26} /><p>暂无有效技能记录</p></div>}
          </section>

          <section className="profile-section">
            <div className="section-heading"><h3>等级记录</h3><span>{detail.levelHistory.length} 次变化</span></div>
            {detail.levelHistory.length ? <div className="level-history">
              {detail.levelHistory.map((item, index) => <div key={`${item.changedAt}-${index}`}>
                <span className="history-mark" />
                <div><strong>{item.oldLevel} <ChevronRight size={14} /> {item.newLevel}</strong><p>{item.validSkillCount} 个工序，其中 {item.keyProcessCount} 个重点 · {item.changeReason}</p><small>{formatDateTime(item.changedAt)}</small></div>
              </div>)}
            </div> : <div className="empty-line">尚无等级变化记录</div>}
          </section>
        </> : <div className="empty-state full"><UserRound size={30} /><p>选择员工查看技能档案</p></div>}
      </section>
    </div>
  );
}
