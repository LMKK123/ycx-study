# COS 全站静态资源与国内入口

2026-10-25，上海时间。用户授权将能迁移的资源都放到国内，并明确允许使用 COS。

## 现有资源与交付

复用已开通的 CloudBase 上海静态托管，其底层 COS 桶为 `6762-static-ycx-d0gvm56pa0e15ba9d-1406516883`，域名为 `ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com`。没有新建付费环境，没有改桶权限，也没有更改原域名的 DNS。

国内入口：

`https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com/study/index.html?v=6ebc1e959589998b78b9`

这个默认域名由腾讯云提供，首次访问有“确定访问”提示。工具按真实提示点击后已完成浏览器验收；没有移除或绕过腾讯云提示。新域名的登录状态与原域名分开，首次使用需重新登录；已同步的云端账号、学习记录和收藏共用。本机尚未同步的数据仍保留在原域名，不应清除原浏览器存储。

原网址 `https://ycx.lununl.cn` 保留，其首页已更新为本次 COS 资源入口，并显示国内直达链接。访问国内入口可以绕过 Cloudflare 的首页连接；继续使用原网址时，首页 HTML 本身仍经 Cloudflare。

## 迁移范围

共 51 个文件，30,927,959 字节，目录：`study/releases/6ebc1e959589998b78b9/`。

- 首页 HTML、登录启动程序。
- 38 个主站 JavaScript / CSS 文件，覆盖学习、练习、管理、同步、收藏室和上传模块。
- 绘本页面、阅读程序与样式。
- 收藏品图片和两个 GLB 模型，包括约 19 MB 的原模型；没有简化原收藏品或改变永久 ID。
- 练习 JSON 示例、结构定义、模型提示词等下载文件。

83 本绘本的 1,728 个图片、原音和书本资料文件早已位于同一上海环境的 PG 存储，约 228.5 MB，继续复用该已验证版本。数据库和用户上传媒体仍使用 CloudBase；有道单词发音属于外部按需服务，不能通过复制静态构建自动迁移。

## 兼容性

主站业务模块沿用已发布的 `index-CPayKPxF` 构建，只替换公共资源地址、相对模块预加载地址和首页启动程序，保留课内 JSON 导入及学习规则。旧 Cloudflare 不可变资源保留。

绘本 iframe 跨域后，原站的浏览器页码无法直接读取。新增 `readerProgressBridge.js`：只在匹配的 iframe 窗口、精确来源域名和当前 profile 之间传递绘本进度，不传登录令牌；拒绝伪造来源和不合法进度。读取旧页码后，后续翻页同时保存在绘本域名和原站；带时间戳避免旧记录覆盖较新记录。国内站点和绘本同域时沿用正常本地保存。

跨域模板下载使用 fetch / Blob 保留下载行为。

## 验证

- 全部 51 个文件均通过真实公开下载和 SHA-256；脚本/样式 MIME 与原网站 Origin 的 CORS 检查通过。
- 国内 COS 首页真实打开，经默认域名确认提示后：首页、进入单词页面、开始小组、第一道题正常；零页面异常。业务 API 使用内存拦截数据。
- 原网站页面来源、真实 COS 资源：83 本书库、图片 decode、原音 MP3 实际播放、旧页码恢复、新页码回存、伪造消息拒绝、收藏模型 COS 请求、模板下载均通过；没有请求 Cloudflare 下的 assets、reader 或收藏品路径。
- 源码 `npm run build`、`test:startup-ui`、`test:reader-assets`、`test:cloudbase-only` 通过。
- 腾讯云逐文件记录：`.tmp/cos-fullsite/verified.json`；浏览器记录：`browser-validation.json`。

## 发布与回退

- Worker：`study-helper-vocabulary-cn`
- 版本标签：`cos-full-6ebc1e959589998b78b9`
- Worker version ID：`618722b7-6152-4d4d-ae8d-ac8b9be73307`
- Deployment ID：`1fdaf22e-d69c-4f89-bd4b-5dcf3bede293`
- 发布时间：2026-10-25 00:57:17，上海时间。
- 上一版本：`5a0a52e4-96ac-408e-b822-264d44150da9`。

COS 上传采用新版本目录；全部验证后再更新 `study/index.html` 和 Cloudflare 首页。Cloudflare 的上传会话令牌只在内存中传递。

本次隔离准备脚本为 `scripts/prepare-cos-fullsite-release.mjs`，以已发布的 `.tmp/domestic-assets-release` 清单及其镜像为业务基线。它是本次发布的复现入口，**不能不更新基线就拿来发布之后的新功能**。后续应先选定并验证最新业务构建，再上传新版本的全部依赖，最后更新入口；不要把新文件名指向旧版本目录。不得运行删除远端旧资源的 prune。
