# 多能工考核 Agent MVP

一个可本地试验的多能工考核与员工技能库系统。当前没有真实 MES，因此使用 SQLite + 模拟 MES 适配器；Agent 使用本地规则解析，不依赖外部模型或 API Key。

## 启动

```bash
npm install
npm run dev
```

打开 <http://localhost:5173>。

- 前端：Vite + React + TypeScript
- 后端：Node.js + Express + TypeScript
- 数据库：Node.js 内置 `node:sqlite`
- Agent：本地结构化解析器
- 模拟 MES：`server/mes.ts`

首次启动会在 `data/app.db` 创建演示数据。删除该文件后重新启动，可以恢复演示数据。

## 可试验流程

1. 在首页 Agent 输入：

   `工号 10086，考核款号 12345 的开袋工序，安排明天考核`

2. 检查 Agent 从模拟 MES 补全的员工、组织、工序和标准工时，点击“确认创建”。
3. 进入“考核任务”，选择新任务，点击“开始考核”。
4. 点击“录入结果”，默认填写 10 件和批量实际工时，提交审核。
5. 审核通过后，进入“员工技能库”查看技能合并和等级变化。
6. 也可以查询：

   `工号 10086 当前是什么等级？`

演示数据中，张三已有 3 个普通工序，新增 `OP004 开袋` 并审核通过后会从 `1A` 升级为 `2A`。

## 当前试验规则

- 效率 = 标准工时 / 单件实际工时 × 100%。
- 单件实际工时 = 总实际工时 / 考核数量。
- 通过条件 = 效率 >= 70% 且质量合格，审核通过后才计入技能。
- 得分暂按效率计算，最高 100 分。
- 同一员工同一工序按工序代码去重，保留考核历史，当前技能采用最近一次通过记录。
- `1A`: 至少 3 个有效工序。
- `2A`: 至少 4 个有效工序，至少 1 个重点工序。
- `3A`: 至少 5 个有效工序，至少 2 个重点工序。

这些规则来自需求文档的建议值，仅用于试验，正式开发前需要业务确认。

## 常用命令

```bash
npm run typecheck  # 前后端 TypeScript 检查
npm test           # 后端业务/API 测试
npm run build      # 生产构建
npm start          # 生产服务，默认端口 3001
```

## 替换真实依赖

- 替换 MES：实现 `server/mes.ts` 中 `MesAdapter` 接口，保留 `MockMesAdapter` 作为测试夹具。
- 替换 Agent：将 `server/agent.ts` 的本地解析器替换为结构化模型调用，但仍必须返回 `AgentDraft`，并继续走 `/api/agent/confirm` 的权限、校验和幂等流程。
- 替换企微：将当前页面操作映射到企业微信身份、卡片和 H5 表单，核心领域服务不需要改变。

## 部署到服务器

推荐使用 Docker。服务器需要安装 Docker Engine 和 Docker Compose 插件，开放一个对外端口，或由 Nginx/Caddy 反向代理到本机 `3001`。

### 1. 上传项目

在本地项目目录执行：

```bash
scp -r . user@your-server:/opt/multi-skill-assessment-agent
```

如果项目目录包含本地 `node_modules`、`dist` 或 `data`，可以先删除后再上传；Docker 构建不会使用这些目录。

### 2. 启动容器

登录服务器后执行：

```bash
cd /opt/multi-skill-assessment-agent
docker compose up -d --build
docker compose ps
```

访问：

```text
http://your-server-ip:3001
```

检查服务：

```bash
curl http://127.0.0.1:3001/api/health
```

### 3. 更新版本

上传新代码后执行：

```bash
cd /opt/multi-skill-assessment-agent
docker compose up -d --build
```

SQLite 数据保存在 Docker named volume `assessment_data` 中，重新构建容器不会丢失数据。查看卷：

```bash
docker volume ls
docker volume inspect multi-skill-assessment-agent_assessment_data
```

### 4. 备份数据库

至少在更新前备份一次：

```bash
docker compose stop
docker run --rm -v multi-skill-assessment-agent_assessment_data:/data -v "$PWD":/backup alpine tar czf /backup/assessment-data.tar.gz -C /data .
docker compose start
```

### 5. 配置域名和 HTTPS

生产环境不要直接长期暴露 `3001`。建议让 Nginx 或 Caddy 监听 `80/443`，反向代理到 `127.0.0.1:3001`，并配置 HTTPS。当前应用本身不负责 TLS、账号登录和公网访问控制。

如果只是内网试验，可以直接访问 `http://服务器内网地址:3001`，同时在防火墙只允许内网网段访问。

### 非 Docker 部署

服务器也可以直接运行 Node.js 24：

```bash
npm ci
npm run build
PORT=3001 DATABASE_PATH=/var/lib/multi-skill-assessment/app.db npm start
```

建议使用 systemd 或 PM2 托管进程，并单独备份 `DATABASE_PATH` 指向的 SQLite 文件。
