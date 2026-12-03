# COS 接入说明

2026-10-14，上海时间。

## 本次接入

网站原有的任务附件、批量任务附件、知识点附件、习题卡图片共用 `uploadMediaFiles`，已经通过 CloudBase PostgreSQL 存储 API 上传至 COS；沿用现有 `media` 存储桶和权限。

本次新增绘本书库：83 本书、1,083 页、1,029 个点读区域。1,728 个文件共 228,517,525 字节，包括 1,166 张 WebP、478 个 MP3、84 个 JSON。索引、书籍详情、封面、页面图片、点读音频和整本音频统一从 COS 读取。

存储前缀为 `media/raz-reader/53fb5bd249355b67caac/library/`；通过 CloudBase 的永久公开下载入口访问。该地址使用现有 PG 存储 API，不能替换为旧 NoSQL 存储域名，也不能使用临时签名下载地址作为构建配置。

每个文件上传后重新通过公开下载入口下载，对照本地 SHA-256、大小和 Content-Type。媒体和书籍详情验证通过后才上传索引；全部 1,728 个文件校验通过后再切换构建地址。上传清单和结果位于受 Git 忽略保护的 `.tmp/cos-reader/manifest.json`、`.tmp/cos-reader/verified.json`。

配置 `VITE_READER_ASSET_BASE_URL` 后，阅读器仍在原网站的同源 iframe 中运行，媒体通过 CloudBase 网关从 COS 读取。网站部署包不再包含书库，现有构建为 36 个文件、3,414,187 字节。源书库保留在本地 `public/raz-reader/library`。

阅读进度仍按账号保存在浏览器；学习记录和收藏记录继续走原数据库同步流程。

## 更新书库

1. 更新本地 `public/raz-reader/library`。
2. 执行 `npm run cos:reader:upload`。脚本先检查全部书籍的资源引用，再按全库内容生成新版本目录；重试时跳过已上传且 MD5/大小一致的对象，但仍重新下载验证 SHA-256。
3. 等待脚本成功，将输出的永久地址写入 `.env.local` 中的 `VITE_READER_ASSET_BASE_URL`。不要在上传未完成时切换。
4. 执行 `npm run build`，启动预览，执行 `npm run test:reader-assets` 和 `npm run test:reader-cos-ui`。
5. 使用项目原有的 Pages 发布命令发布 `dist`。

旧版本没有被删除。回退可以恢复此前的 Pages 部署，或将配置改回旧版本地址。清空 `VITE_READER_ASSET_BASE_URL` 后重新构建可恢复本地书库发布。

## 验证与发布

资源地址与路径边界测试、完整构建、全部文件 SHA-256 校验通过。真实浏览器验证了 83 本书书架、COS 封面和内页、MP3 播放、语速、翻页停止播放、手机布局和刷新恢复进度。浏览器测试不写入业务数据库。

已发布到原网站 `https://ycx.lununl.cn`，对应 Pages 部署 `https://2be99151.kids-practice.pages.dev`。

正式网址的浏览器复查也通过。本机代理会把 CloudBase 网关解析到 `198.18.*`，曾使 Chromium 刷新后的跨域读取被本地网络访问策略拦截；最终在独立测试浏览器中使用 HTTPS 公开 DNS 查得的公网 IP 完成验收，没有修改系统 DNS、代理或网站安全设置。线上页面与 COS 索引的 HTTP 检查均返回 200。
