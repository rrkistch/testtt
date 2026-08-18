import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, LoaderCircle, RefreshCw, UploadCloud, UsersRound, XCircle } from 'lucide-react';
import { ChangeEvent, DragEvent, useRef, useState } from 'react';
import { api } from '../api';
import type { ImportPreview, ImportResult } from '../types';

export function ImportView({ employeeCount, onRefresh, onOpenSkills }: {
  employeeCount: number;
  onRefresh: () => Promise<void>;
  onOpenSkills: () => void;
}) {
  const [type, setType] = useState<'employees' | 'assessments'>('employees');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  function reset(nextType = type) {
    setType(nextType);
    setFile(null);
    setPreview(null);
    setResult(null);
    setError('');
    if (inputRef.current) inputRef.current.value = '';
  }

  async function selectFile(selected: File | null) {
    if (!selected) return;
    if (!/\.xlsx?$/i.test(selected.name)) {
      setError('只支持 .xlsx 或 .xls 文件');
      return;
    }
    setFile(selected);
    setResult(null);
    setPreview(null);
    setBusy(true);
    setError('');
    try {
      setPreview(await api.importPreview(selected, type));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel 预览失败');
    } finally {
      setBusy(false);
    }
  }

  async function execute() {
    if (!file || !preview?.validCount) return;
    setBusy(true);
    setError('');
    try {
      const importResult = await api.importExecute(file, type);
      setResult(importResult);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel 导入失败');
    } finally {
      setBusy(false);
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    void selectFile(event.dataTransfer.files[0] || null);
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    void selectFile(event.target.files?.[0] || null);
  }

  return (
    <div className="import-layout">
      <section className="import-main-panel">
        <header className="import-header">
          <div>
            <span className="eyebrow">本地数据源</span>
            <h2>Excel 一键导入</h2>
            <p>员工名单与考核记录直接进入本地技能库</p>
          </div>
          <div className="import-type-switch" role="tablist">
            <button className={type === 'employees' ? 'active' : ''} onClick={() => reset('employees')}><UsersRound size={16} />员工名单</button>
            <button className={type === 'assessments' ? 'active' : ''} onClick={() => reset('assessments')}><FileSpreadsheet size={16} />考核任务</button>
          </div>
        </header>

        {!result && <>
          <div className="import-toolbar">
            <div className="import-sequence">
              <span className={type === 'employees' ? 'active' : 'done'}>1</span><strong>先导入员工名单</strong>
              <i />
              <span className={type === 'assessments' ? 'active' : ''}>2</span><strong>再导入考核任务</strong>
            </div>
            <a className="secondary-button" href={api.templateUrl(type)}><Download size={16} />下载{type === 'employees' ? '员工' : '考核'}模板</a>
          </div>

          {!preview && (
            <div className={`upload-zone ${busy ? 'busy' : ''}`} onDragOver={(event) => event.preventDefault()} onDrop={drop} onClick={() => !busy && inputRef.current?.click()}>
              <input ref={inputRef} type="file" accept=".xlsx,.xls" onChange={choose} hidden />
              {busy ? <LoaderCircle className="spin" size={34} /> : <span className="upload-icon"><UploadCloud size={28} /></span>}
              <strong>{busy ? '正在解析 Excel' : '选择或拖入 Excel 文件'}</strong>
              <small>支持 xlsx、xls，单个文件不超过 10 MB</small>
            </div>
          )}

          {error && <div className="import-error"><XCircle size={17} />{error}</div>}

          {preview && <PreviewPanel preview={preview} fileName={file?.name || ''} busy={busy} onReset={() => reset(type)} onExecute={execute} />}
        </>}

        {result && <ResultPanel result={result} onAgain={() => reset(type)} onOpenSkills={onOpenSkills} />}
      </section>

      <aside className="import-side-panel">
        <div className="data-source-state"><FileSpreadsheet size={22} /><div><span>当前数据源</span><strong>Excel 本地数据</strong></div><i /></div>
        <dl className="import-facts">
          <div><dt>员工主档</dt><dd>{employeeCount} 人</dd></div>
          <div><dt>外部接口</dt><dd>无需 MES</dd></div>
          <div><dt>导入策略</dt><dd>工号更新、任务去重</dd></div>
          <div><dt>技能处理</dt><dd>审核通过记录自动合并</dd></div>
        </dl>
        <div className="import-note">
          <AlertTriangle size={17} />
          <div><strong>导入顺序</strong><p>考核任务中的工号必须已存在于员工名单。包含考核结果的记录导入后会自动更新技能和等级。</p></div>
        </div>
        <div className="field-summary">
          <h3>{type === 'employees' ? '员工必填字段' : '考核必填字段'}</h3>
          {(type === 'employees'
            ? ['工号', '姓名']
            : ['工号', '工序代码', '工序名称', '标准工时', '计划考核日期']
          ).map((field) => <span key={field}>{field}</span>)}
        </div>
      </aside>
    </div>
  );
}

function PreviewPanel({ preview, fileName, busy, onReset, onExecute }: {
  preview: ImportPreview;
  fileName: string;
  busy: boolean;
  onReset: () => void;
  onExecute: () => void;
}) {
  const visibleHeaders = preview.headers.slice(0, 7);
  return (
    <div className="preview-area">
      <div className="preview-summary">
        <span className="file-tile"><FileSpreadsheet /></span>
        <div><strong>{fileName}</strong><small>{preview.headers.length} 个字段 · {preview.rowCount} 行数据</small></div>
        <div className="preview-count valid"><span>可导入</span><strong>{preview.validCount}</strong></div>
        <div className="preview-count invalid"><span>错误行</span><strong>{preview.errors.length}</strong></div>
      </div>

      {preview.sample.length > 0 && <div className="preview-table-wrap"><table className="preview-table"><thead><tr>{visibleHeaders.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>
        {preview.sample.map((row, index) => <tr key={index}>{visibleHeaders.map((header) => <td key={header}>{String(row[header] ?? '') || '—'}</td>)}</tr>)}
      </tbody></table></div>}

      {preview.errors.length > 0 && <div className="validation-list">
        <div className="validation-heading"><AlertTriangle size={16} /><strong>需要处理的行</strong><span>错误行不会导入</span></div>
        {preview.errors.slice(0, 8).map((item, index) => <div key={`${item.row}-${index}`}><span>第 {item.row} 行</span><strong>{item.field ? `${item.field}：` : ''}{item.message}</strong></div>)}
        {preview.errors.length > 8 && <small>另有 {preview.errors.length - 8} 条错误</small>}
      </div>}

      <div className="preview-actions">
        <button className="secondary-button" onClick={onReset}><RefreshCw size={16} />重新选择</button>
        <button className="primary-button" onClick={onExecute} disabled={busy || preview.validCount === 0}>
          {busy ? <LoaderCircle size={16} className="spin" /> : <UploadCloud size={16} />}导入 {preview.validCount} 行
        </button>
      </div>
    </div>
  );
}

function ResultPanel({ result, onAgain, onOpenSkills }: { result: ImportResult; onAgain: () => void; onOpenSkills: () => void }) {
  return (
    <div className="import-result">
      <span className="result-check"><CheckCircle2 size={38} /></span>
      <span className="eyebrow">导入完成</span>
      <h2>{result.message}</h2>
      <div className="result-stats">
        <div><span>成功导入</span><strong>{result.imported}</strong></div>
        <div><span>重复跳过</span><strong>{result.skipped}</strong></div>
        <div><span>更新员工</span><strong>{result.affectedEmployees}</strong></div>
        <div><span>错误行</span><strong>{result.errors.length}</strong></div>
      </div>
      <div className="result-actions"><button className="secondary-button" onClick={onAgain}>继续导入</button><button className="primary-button" onClick={onOpenSkills}><UsersRound size={16} />查看员工技能库</button></div>
    </div>
  );
}
