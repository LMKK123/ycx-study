# 绘本点读

这是首页「绘本点读」使用的 React 阅读器源码。阅读器在 iframe 内运行；学习站顶部负责返回，底部复用练习的录音评分组件，凭据保留在学习站内。阅读页只展示绘本图片点读、翻页和双语文本；播放工具栏已移除。

- 首页第三张卡片 → 绘本点读；单词认读 → 课内默写。
- `npm run build` 会先编译这里的源码，再构建整个学习网站。`npm run build:reader` 单独刷新阅读器；本地开发时修改这里的文件后运行它。
- 本地书库源文件在 `public/raz-reader/library`：83 本、1083 页、1029 个点读区域。请保留源文件以便更新、核验和回退。
- 配置 `VITE_READER_ASSET_BASE_URL` 后，索引、书籍 JSON、封面、内页和音频从 COS 加载，构建产物不再复制整个书库。未配置时仍使用本地书库。
- 更新书库：先运行 `npm run cos:reader:upload`，等待全部文件 SHA-256 校验通过；再将输出地址写入项目根目录 `.env.local` 的 `VITE_READER_ASSET_BASE_URL`，最后构建并发布。上传按全库内容生成版本目录，旧版本仍保留。核验记录在 `.tmp/cos-reader/verified.json`。
- 点开书架上的绘本，从第一页自动播放；“继续上次的阅读”接着进度播放。翻页停止旧音频并自动播放新页，浏览器阻止自动播放时可点图片文字重试。点读区域默认显示，旧喇叭小区域扩大为文本带，精确坐标可通过内容 JSON 补入。下方英文单词使用背单词相同的有道发音入口。
- 双语内容与图片、音频分开发布：`public/raz-reader/content/`；补录入口、83 本模板及操作步骤见 [AI 补录说明](../reader-content/AI补录说明.md)。缺英文的页面保留录音占位，补齐后自动开放评分。
- 阅读进度按账号保存在 IndexedDB，未接入云同步。录音分数通过现有 CloudBase 练习评分服务保存到学习档案，source 为 `picture_book`。
- `npm run test:reader-reading-ui` 使用模拟评分、真实浏览器录音和拦截媒体，检查自动播放、逐词发音、评分保存/取消/错误以及 320/375/390/1440 屏幕布局。
- `npm run test:reader-ui` 使用模拟账号和拦截的接口检查整合，不写入线上学习数据。
- 当前发布构建使用 `npm run build:cloudbase`，产物为 `dist-cloudbase`，发布方式见根目录 `AGENTS.md`。
- `npm run test:reader-assets` 检查地址与路径边界，`npm run test:reader-cos-ui` 在构建预览或 `STUDY_PREVIEW_URL` 指定网址验证真实 COS 图片、音频和阅读进度。
