import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { AppDatabase } from './db.js';
import { createDatabase } from './db.js';
import { createApp } from './app.js';

let db: AppDatabase;

beforeEach(() => {
  db = createDatabase(':memory:');
});

afterEach(() => db.close());

describe('assessment agent MVP', () => {
  it('parses a natural language request into a confirmed MES draft', async () => {
    const response = await request(createApp(db))
      .post('/api/agent/messages')
      .send({ message: '工号 10086，考核款号 12345 的开袋工序，安排明天考核' })
      .expect(200);

    expect(response.body.kind).toBe('draft');
    expect(response.body.draft).toMatchObject({
      employeeNo: '10086',
      processCode: 'OP004',
      isKeyProcess: true,
      standardTime: 12,
      assessorName: '王考核员',
    });
  });

  it('completes creation, assessment, review and 2A upgrade', async () => {
    const app = createApp(db);
    const confirmation = await request(app)
      .post('/api/agent/confirm')
      .send({
        employeeNo: '10086',
        styleNo: '12345',
        processCode: 'OP004',
        plannedDate: '2026-05-01',
        assessorName: '王考核员',
      })
      .expect(201);

    const taskId = confirmation.body.id;
    await request(app).post(`/api/tasks/${taskId}/start`).send({}).expect(200);

    const result = await request(app)
      .post(`/api/tasks/${taskId}/results`)
      .send({
        assessmentDate: '2026-05-01',
        quantity: 10,
        totalActualTime: 150,
        qualityResult: 'qualified',
        onsiteComment: '动作稳定',
      })
      .expect(200);
    expect(result.body.result.efficiency).toBe(80);
    expect(result.body.status).toBe('pending_review');

    await request(app)
      .post(`/api/tasks/${taskId}/review`)
      .send({ approved: true })
      .expect(200);

    const employee = await request(app).get('/api/employees/1').expect(200);
    expect(employee.body.currentLevel).toBe('2A');
    expect(employee.body.skillCount).toBe(4);
    expect(employee.body.keyProcessCount).toBe(1);
    expect(employee.body.levelHistory[0]).toMatchObject({ oldLevel: '1A', newLevel: '2A' });
  });

  it('blocks invalid time data and duplicate active tasks', async () => {
    const app = createApp(db);
    const draft = {
      employeeNo: '10087',
      styleNo: '12345',
      processCode: 'OP001',
      plannedDate: '2026-05-02',
    };
    const task = await request(app).post('/api/agent/confirm').send(draft).expect(201);
    await request(app).post('/api/agent/confirm').send(draft).expect(409);
    await request(app).post(`/api/tasks/${task.body.id}/start`).send({}).expect(200);
    await request(app)
      .post(`/api/tasks/${task.body.id}/results`)
      .send({ assessmentDate: '2026-05-02', quantity: 0, totalActualTime: 10, qualityResult: 'qualified' })
      .expect(400);
  });

  it('answers an employee level query without creating a task', async () => {
    const response = await request(createApp(db))
      .post('/api/agent/messages')
      .send({ message: '工号 10086 当前是什么等级？' })
      .expect(200);
    expect(response.body.kind).toBe('answer');
    expect(response.body.message).toContain('当前等级为 1A');
  });
});
