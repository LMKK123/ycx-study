# CloudBase 静态托管发布

项目：`C:\Users\15899\DeskBox\文件夹\总\学习\study-helper`。

固定目标为国内站上海环境 `ycx-d0gvm56pa0e15ba9d`，地域 `ap-shanghai`。默认地址：

https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com/

## 发布

在项目目录运行：

```powershell
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
tcb env list --region ap-shanghai --json
tcb validate --json
npm run cloudbase:deploy
```

该命令先构建绘本和主站到 `dist-cloudbase`，运行 CloudBase 专用后端核查，再通过 `tcb hosting deploy` 上传，并核对远端文件大小/MD5。CLI 默认最后上传各级 `index.html`。最后执行独立的 HTTP 状态、MIME、SHA-256 校验。没有删除旧资源或切换 DNS 的步骤。

也可分别执行：

```powershell
npm run build:cloudbase
tcb hosting deploy ./dist-cloudbase --env-id ycx-d0gvm56pa0e15ba9d --region ap-shanghai --verify
npm run cloudbase:verify
```

CLI 3.8.6 下请省略根目录目标参数，不要在 `dist-cloudbase` 后添加 `/`；本次测试发现后者上传成功但一致性校验将 `/assets/...` 与 `assets/...` 视作不同键，误报全部缺失。省略参数后 60 个文件全部上传及校验成功。

`cloudbaserc.json` 记录同一目标和构建目录。构建脚本固定 CloudBase 环境与地域，清空主站的远程 JS/CSS/公共资源基址，使用同源 `/assets/`。绘本媒体继续使用 `.env.local` 的 CloudBase 存储地址。发布只上传构建目录；私密配置不进入发布目录。

依赖沿用现有安装。`.env.local` 需要有效的 CloudBase **publishable key**；不要将账号凭据、API Key 或登录 token 写进脚本、配置或报告。

## 验收及默认域名限制

2026-10-28 已完成：60 个文件（31,775,146 字节）上传成功、CLI 一致性校验通过；43 个主站/绘本 HTML、JS、CSS 返回 200、MIME 正确、SHA-256 与本地一致。入口为 `/assets/index-DzJQT650.js`。HTTP 详细结果位于 `.tmp/cloudbase-publish/verification.json`。

默认域名受平台策略限制：[默认域名访问限制及中间页](https://docs.cloudbase.net/service/alias)。实际测试中首次浏览器导航返回 404 的“风险提醒”页面，倒计时结束后点击“确定访问”即可进入网站。普通资源请求可能带 `Content-Disposition: attachment`，其 JS 的 `Content-Type` 仍为 `application/javascript`，浏览器模块能够正常加载。不能把普通 fetch 的首页 200 当作首次浏览器直接打开即无提示。

Edge 浏览器线上静态资源测试通过：提示页继续后显示登录页，使用拦截的隔离账号接口打开学习首页并导入管理模块，18 个实际 JS/CSS 请求均为 200，页面错误和失败请求均为 0。此测试验证线上前端资源与运行，不使用真实账号、不写真实业务数据；没有验证真实账号登录或完整学习业务。结果与桌面/手机截图位于 `.tmp/cloudbase-publish/`。

现有启动/故障恢复回归在此构建上通过，包括模块、样式、数据库请求停滞后的恢复和本机数据保留。测试用 Playwright 安装于忽略目录 `.tmp/cloudbase-publish/browser-runtime`，没有增加项目依赖。

正式域名 `ycx.lununl.cn` 在 CloudBase 的只读查询中为 `Status=FAIL`、`DNSStatus=EMPTY`。本次没有切换正式域名、Cloudflare Worker 或 DNS。去掉平台提示需要后续完成自定义域名接入，不属于本次静态文件发布。

参考：[CloudBase 静态托管 CLI](https://docs.cloudbase.net/cli-v1/hosting)。
