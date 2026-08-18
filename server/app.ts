import express from 'express';
import multer from 'multer';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { AppDatabase } from './db.js';
import {
  executeWorkbook,
  previewWorkbook,
  createTemplate,
  type ImportType,
} from './excel-import.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});
import { LocalDataAdapter } from './mes.js';
import {
  DomainError,
  createAssessmentTask,
  getAuditLogs,
  getDashboard,
  getEmployeeDetail,
  getTask,
  listEmployees,
  listTasks,
  reviewAssessment,
  startTask,
  submitAssessmentResult,
} from './domain.js';
import { handleAgentMessage } from './agent.js';

const agentMessageSchema = z.object({ message: z.string().min(1).max(500) });
const confirmSchema = z.object({
  employeeNo: z.string().min(1),
  styleNo: z.string().min(1),
  processCode: z.string().min(1),
  plannedDate: z.string().date(),
  assessorName: z.string().max(40).optional(),
  remark: z.string().max(200).optional(),
});
const resultSchema = z.object({
  assessmentDate: z.string().date(),
  quantity: z.number().int().positive(),
  totalActualTime: z.number().positive(),
  qualityResult: z.enum(['qualified', 'unqualified']),
  onsiteComment: z.string().max(500).optional(),
  failReason: z.string().max(300).optional(),
});
const reviewSchema = z.object({
  approved: z.boolean(),
  reason: z.string().max(300).optional(),
});
const importTypeSchema = z.enum(['employees', 'assessments']);

export function createApp(db: AppDatabase) {
  const app = express();
  const localData = new LocalDataAdapter(db);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_request, response) => {
    response.json({ ok: true, dataMode: 'excel-local', agentMode: 'local-rules', database: 'sqlite' });
  });

  app.get('/api/dashboard', (_request, response) => response.json(getDashboard(db)));
  app.get('/api/tasks', (_request, response) => response.json(listTasks(db)));
  app.get('/api/tasks/:id', (request, response) => response.json(getTask(db, Number(request.params.id))));
  app.get('/api/employees', (_request, response) => response.json(listEmployees(db)));
  app.get('/api/employees/:id', (request, response) => response.json(getEmployeeDetail(db, Number(request.params.id))));
  app.get('/api/audit-logs', (_request, response) => response.json(getAuditLogs(db)));

  app.get('/api/imports/template/:type', (request, response) => {
    const type = importTypeSchema.parse(request.params.type);
    const buffer = createTemplate(type);
    response
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .set('Content-Disposition', `attachment; filename="${type === 'employees' ? '员工名单模板' : '考核任务模板'}.xlsx"`)
      .send(buffer);
  });

  app.post('/api/imports/preview', upload.single('file'), (request, response) => {
    const type = importTypeSchema.parse(request.body.type);
    if (!request.file) throw new DomainError('请选择 Excel 文件');
    response.json(previewWorkbook(db, request.file.buffer, type, request.file.originalname));
  });

  app.post('/api/imports/execute', upload.single('file'), (request, response) => {
    const type = importTypeSchema.parse(request.body.type);
    if (!request.file) throw new DomainError('请选择 Excel 文件');
    response.json(executeWorkbook(db, request.file.buffer, type, request.file.originalname));
  });

  app.post('/api/agent/messages', (request, response) => {
    const input = agentMessageSchema.parse(request.body);
    response.json(handleAgentMessage(db, localData, input.message));
  });

  app.post('/api/agent/confirm', (request, response) => {
    const input = confirmSchema.parse(request.body);
    const task = createAssessmentTask(db, localData, input);
    response.status(201).json(task);
  });

  app.post('/api/tasks/:id/start', (request, response) => {
    response.json(startTask(db, Number(request.params.id)));
  });

  app.post('/api/tasks/:id/results', (request, response) => {
    const input = resultSchema.parse(request.body);
    response.json(submitAssessmentResult(db, Number(request.params.id), input));
  });

  app.post('/api/tasks/:id/review', (request, response) => {
    const input = reviewSchema.parse(request.body);
    response.json(reviewAssessment(db, Number(request.params.id), input.approved, input.reason));
  });

  const staticDir = join(process.cwd(), 'dist');
  if (existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('*path', (_request, response) => response.sendFile(join(staticDir, 'index.html')));
  }

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: '输入数据不完整或格式不正确', issues: error.issues });
      return;
    }
    if (error instanceof DomainError) {
      response.status(error.statusCode).json({ error: error.message });
      return;
    }
    console.error(error);
    response.status(500).json({ error: '系统处理失败，请稍后重试' });
  });

  return app;
}
