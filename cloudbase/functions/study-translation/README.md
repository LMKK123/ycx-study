# 翻译语义评分服务

将本目录作为独立 CloudBase 云函数 `study-translation` 部署到上海环境 `ycx-d0gvm56pa0e15ba9d`，Node.js 20 或以上，超时建议 30 秒。入口 `index.main`。使用与现有 `study-ise` 相同的 HTTP 云函数入口、发布密钥及 CORS 策略（仅允许实际网站域名），不要开放无鉴权的转发接口。

在云函数服务端环境变量中配置：

| 变量 | 用途 |
| --- | --- |
| `CLOUDBASE_ENV_ID` | `ycx-d0gvm56pa0e15ba9d` |
| `PUBLISHABLE_KEY` | 与当前前端一致的 CloudBase 发布密钥 |
| `SILICONFLOW_API_KEY` | 硅基流动 API 密钥，仅保存在服务端 |
| `SILICONFLOW_SYSTEMONE_MODEL` | 可选，默认 `Kev-4b`，亦可按平台支持情况设置 `SemIf` |

不要将硅基流动密钥写入前端 `VITE_*`、JSON 题包或代码仓库。2026-11-10 已按用户授权完成本函数部署和服务端密钥配置；密钥值不包含在本地部署文件中。当前函数状态 Active，同日已发布前端，线上翻译模板、schema、静态资源与跨域入口已核验。

服务使用硅基流动官方 `POST https://api.siliconflow.cn/v1/systemone` 协议，一次请求提交各语义单位和整体意思的 `noul` 判断；`noul` 是 0–1 概率，当前阈值 0.5。模型缺失某个判定、概率非法、超时、401/429/5xx 时明确失败，不生成替代分数。前端保留译文供重试。所有请求先通过已有 CloudBase 会话 RPC 验证；主账号代管学生时沿用该 RPC 的授权。

官方文档：<https://docs.siliconflow.cn/docs/api/systemone-post>（2026-11-10 核对）。该接口为 Alpha，模型名和响应协议变更时需重新验证。本地单元/浏览器测试不调用真实 AI、不修改线上题库；本次部署另执行了三次真实 SystemOne 请求，记录见 `docs/validation/translation-siliconflow-live-20261110.json`。

本环境仍同时使用旧函数安全规则与用户 OPA 策略。部署时只在旧规则中增加 `study-translation.invoke: true`，保留 `*` 和 `study-ise` 原值；OPA 中只追加本环境精确的 POST `/v1/functions/study-translation` 允许条件。函数内部在访问硅基流动前校验原应用会话。无会话或伪造会话不会获得分数，其他函数及数据库匿名隔离已复查。

本地验证：

```powershell
npm run test:translation
npm run test:translation-ui
node scripts/validate-exercise-file.mjs public/exercise-templates/translation.example.json
```

浏览器用例包含：遗漏 by bus 标红，首答 5/7、重译 7/7 后首答仍为 5/7，云端失败可继续，刷新后保留原记录，补传无重复，导出只剩未覆盖的 apple，后台勾选候选词进入实际每日计划。
