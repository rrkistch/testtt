import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import * as XLSX from 'xlsx';
import type { AppDatabase } from './db.js';
import { createDatabase } from './db.js';
import { createApp } from './app.js';

let db: AppDatabase;

beforeEach(() => {
  db = createDatabase(':memory:');
});

afterEach(() => db.close());

function workbook(rows: Array<Record<string, unknown>>) {
  const sheet = XLSX.utils.json_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '导入数据');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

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

  it('imports employees and approved assessments into the skill library', async () => {
    const app = createApp(db);
    const employeeFile = workbook([{
      工号: '10100',
      姓名: '测试员工',
      部门: '车缝部',
      车间: '三车间',
      岗位: '缝纫工',
      在职状态: '在职',
    }]);

    const preview = await request(app)
      .post('/api/imports/preview')
      .field('type', 'employees')
      .attach('file', employeeFile, 'employees.xlsx')
      .expect(200);
    expect(preview.body).toMatchObject({ rowCount: 1, validCount: 1, errors: [] });

    const employeeImport = await request(app)
      .post('/api/imports/execute')
      .field('type', 'employees')
      .attach('file', employeeFile, 'employees.xlsx')
      .expect(200);
    expect(employeeImport.body.imported).toBe(1);

    const employees = await request(app).get('/api/employees').expect(200);
    const importedEmployee = employees.body.find((item: { employeeNo: string }) => item.employeeNo === '10100');
    expect(importedEmployee).toBeTruthy();

    const assessmentFile = workbook([{
      任务编号: 'TASK-EXCEL-001',
      工号: '10100',
      款号: 'STYLE-X',
      工序代码: 'OPX01',
      工序名称: '测试重点工序',
      工序性质: '重点工序',
      是否重点工序: '是',
      标准工时: 10,
      计划考核日期: '2026-08-20',
      实际考核日期: '2026-08-20',
      考核数量: 10,
      总实际工时: 120,
      质量结果: '合格',
      是否通过: '通过',
      审核人: '导入审核员',
    }]);

    const assessmentImport = await request(app)
      .post('/api/imports/execute')
      .field('type', 'assessments')
      .attach('file', assessmentFile, 'assessments.xlsx')
      .expect(200);
    expect(assessmentImport.body).toMatchObject({ imported: 1, affectedEmployees: 1 });

    const detail = await request(app).get(`/api/employees/${importedEmployee.id}`).expect(200);
    expect(detail.body).toMatchObject({ skillCount: 1, keyProcessCount: 1, currentLevel: '未定级' });
    expect(detail.body.skills[0]).toMatchObject({ processCode: 'OPX01', latestEfficiency: 83.33 });

    const tasks = await request(app).get('/api/tasks').expect(200);
    expect(tasks.body.find((item: { taskNo: string }) => item.taskNo === 'TASK-EXCEL-001')).toMatchObject({ status: 'passed' });

    const duplicate = await request(app)
      .post('/api/imports/execute')
      .field('type', 'assessments')
      .attach('file', assessmentFile, 'assessments.xlsx')
      .expect(200);
    expect(duplicate.body).toMatchObject({ imported: 0, skipped: 1 });
  });

  it('rejects assessment rows whose employee has not been imported', async () => {
    const response = await request(createApp(db))
      .post('/api/imports/preview')
      .field('type', 'assessments')
      .attach('file', workbook([{
        工号: '99999', 工序代码: 'OPZ01', 工序名称: '不存在员工工序', 标准工时: 10, 计划考核日期: '2026-08-20',
      }]), 'invalid.xlsx')
      .expect(200);
    expect(response.body.validCount).toBe(0);
    expect(response.body.errors[0].message).toContain('请先导入员工名单');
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
