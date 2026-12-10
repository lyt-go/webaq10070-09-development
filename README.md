# 构建溯源审查台

登记构建产物溯源，核对编译版本中的依赖列表与签名摘要。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 构建产物 | `artifact` | 构建产物 | 产物路径、编译版本、签名摘要 |
| 依赖清单 | `dep` | 依赖清单 | 包名、安装版本、许可类型 |
| 锁定文件 | `lock` | 锁定文件 | 文件路径、锁定算法、锁定版本 |
| 许可证审计 | `license` | 许可证审计 | 许可名称、使用范围、合规判定 |
| 漏洞记录 | `vuln` | 漏洞记录 | 漏洞编号、受影响包、严重等级 |
| 补丁管理 | `patch` | 补丁管理 | 补丁编号、目标版本、应用时刻 |
| 构建配置 | `config` | 构建配置 | 配置键、配置值、生效环境 |
| 流水线记录 | `pipeline` | 流水线记录 | 运行编号、触发人、执行时长 |
| 签名验证 | `sign` | 签名验证 | 签名对象、签名算法、验证结果 |
| 环境变量 | `env_var` | 环境变量 | 变量键、脱敏值、注入方式 |
| 镜像层 | `docker` | 镜像层 | 层摘要、创建指令、层体积 |
| 构建缓存 | `cache2` | 构建缓存 | 缓存键、命中次数、失效规则 |
| 回滚记录 | `rollback` | 回滚记录 | 回滚版本、原版本号、回滚原因 |
| 构建标签 | `tag` | 构建标签 | 标签名称、绑定提交、创建时刻 |
| 构建监控 | `monitor` | 构建监控 | 监控项、阈值、当前值 |
| 审计日志 | `audit` | 审计日志 | 操作人、操作名称、操作时刻 |
| 密钥扫描 | `secrets` | 密钥扫描 | 扫描对象、命中规则、处理方式 |
| 部署验证 | `deploy` | 部署验证 | 部署环境、验证脚本、通过标记 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `build-trace-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 回滚产物预览与依据预览办理部署核验

值班人在「回滚记录」页对每条回滚单点「产物预览」，即可按该回滚单选择的**目标版本**
查阅能恢复的构建产物及各自签名情况，并直接在预览里发起本次回滚的部署核验。

- 预览与核验代码位于 `frontend/src/rollback-preview/`，通过 `defineAsyncComponent`
  与动态 `import()` 切成独立 chunk：只浏览回滚/部署列表时浏览器不会下载预览详情资源，
  打开预览或核对依据时才按需加载。
- 每次打开预览都生成新的预览依据编号（`RBPV-XXXX`）并把当时的产物范围、签名记录状态
  固化为不可变快照，独立持久化在 localStorage 的 `build-trace-desk:rollback-previews`。
  退回列表重选另一版本必须重开预览，得到的是新编号、新范围；旧预览不受影响。
- 发起核验时对快照内签名做**实时复核**：预览打开后被撤回（含正在撤回）的签名
  `counted=false`，绝不会被当作新确认的记录；范围里存在失效/未通过签名时，
  「通过」结论会被拦截。撤回中的签名不阻塞从已打开预览办理，可登记为「警告/未通过」。
- 办理结果写入「部署验证」并带 `预览依据编号/核验办理编号（RBVR-XXXX）` 等扩展字段，
  备注里交代使用的是哪次预览；部署验证页可点「核对预览依据」回看办理当时逐条复核结论，
  第一次办理已写入的结果始终按原决定可核对。
- 领域不变量冒烟测试（快照固化、撤回不计入、重选版本得新范围、依据可复核）：

```bash
cd frontend
npm run test:rollback-preview
```
