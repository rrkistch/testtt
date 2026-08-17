import { Bot, Check, CornerDownLeft, Database, LoaderCircle, RotateCcw, Sparkles, User } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api } from '../api';
import type { AgentDraft, AgentResponse } from '../types';

interface ChatMessage {
  id: number;
  role: 'agent' | 'user';
  text: string;
  draft?: AgentDraft;
}

interface AgentPanelProps {
  onTaskCreated: () => Promise<void>;
  onEmployeeOpen: (employeeId: number) => void;
}

export function AgentPanel({ onTaskCreated, onEmployeeOpen }: AgentPanelProps) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<AgentDraft | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 1, role: 'agent', text: '你好，我是考核助手。可以创建考核任务，也可以查询员工技能等级。' },
  ]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    setMessages((items) => [...items, { id: Date.now(), role: 'user', text }]);
    setBusy(true);
    try {
      const response = await api.agentMessage(text);
      handleResponse(response);
    } catch (error) {
      pushAgent(error instanceof Error ? error.message : '处理失败');
    } finally {
      setBusy(false);
    }
  }

  function handleResponse(response: AgentResponse) {
    if (response.kind === 'draft') {
      setDraft(response.draft);
      setMessages((items) => [...items, { id: Date.now(), role: 'agent', text: response.message, draft: response.draft }]);
      return;
    }
    setMessages((items) => [...items, {
      id: Date.now(), role: 'agent', text: response.message,
    }]);
    if (response.kind === 'answer' && response.employeeId) {
      window.setTimeout(() => onEmployeeOpen(response.employeeId!), 450);
    }
  }

  function pushAgent(text: string) {
    setMessages((items) => [...items, { id: Date.now(), role: 'agent', text }]);
  }

  async function confirm() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const task = await api.confirmDraft(draft);
      setDraft(null);
      pushAgent(`任务 ${task.taskNo} 已创建，并分配给 ${task.assessorName}。`);
      await onTaskCreated();
    } catch (error) {
      pushAgent(error instanceof Error ? error.message : '创建失败');
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    setDraft(null);
    setMessages([{ id: Date.now(), role: 'agent', text: '新会话已开始。' }]);
  }

  return (
    <section className="agent-tool" aria-label="考核 Agent">
      <header className="panel-header">
        <div className="panel-title-group">
          <span className="icon-box agent-icon"><Sparkles size={18} /></span>
          <div>
            <h2>考核 Agent</h2>
            <p><span className="live-dot" />本地规则解析 · 模拟 MES</p>
          </div>
        </div>
        <button className="icon-button" onClick={clear} title="新建会话" aria-label="新建会话">
          <RotateCcw size={17} />
        </button>
      </header>

      <div className="chat-stream" aria-live="polite">
        {messages.map((message) => (
          <div className={`chat-row ${message.role}`} key={message.id}>
            <span className="avatar">{message.role === 'agent' ? <Bot size={16} /> : <User size={16} />}</span>
            <div className="chat-content">
              <p>{message.text}</p>
              {message.draft && draft && message.draft.processCode === draft.processCode && (
                <DraftConfirmation draft={draft} busy={busy} onConfirm={confirm} onCancel={() => setDraft(null)} />
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="chat-row agent">
            <span className="avatar"><Bot size={16} /></span>
            <div className="typing"><LoaderCircle size={15} className="spin" /> 正在核对基础数据</div>
          </div>
        )}
      </div>

      <form className="agent-composer" onSubmit={submit}>
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="例如：工号 10086，款号 12345，明天考核开袋"
          aria-label="输入考核需求"
          disabled={busy}
        />
        <button className="send-button" type="submit" disabled={!input.trim() || busy} aria-label="发送">
          <CornerDownLeft size={18} />
        </button>
      </form>
    </section>
  );
}

function DraftConfirmation({ draft, busy, onConfirm, onCancel }: {
  draft: AgentDraft;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="confirmation-sheet">
      <div className="confirmation-source"><Database size={14} /> 模拟 MES 已匹配</div>
      <dl className="confirm-grid">
        <div><dt>员工</dt><dd>{draft.employeeName} · {draft.employeeNo}</dd></div>
        <div><dt>组织</dt><dd>{draft.department} / {draft.workshop}</dd></div>
        <div><dt>款号</dt><dd>{draft.styleNo}</dd></div>
        <div><dt>工序</dt><dd>{draft.processName} · {draft.processCode}</dd></div>
        <div><dt>标准工时</dt><dd>{draft.standardTime} 分钟</dd></div>
        <div><dt>计划日期</dt><dd>{draft.plannedDate}</dd></div>
        <div><dt>考核人员</dt><dd>{draft.assessorName}</dd></div>
        <div><dt>工序性质</dt><dd>{draft.isKeyProcess ? '重点工序' : '普通工序'}</dd></div>
      </dl>
      <div className="confirmation-actions">
        <button className="text-button" onClick={onCancel} disabled={busy}>放弃</button>
        <button className="primary-button compact" onClick={onConfirm} disabled={busy}>
          <Check size={16} /> 确认创建
        </button>
      </div>
    </div>
  );
}
