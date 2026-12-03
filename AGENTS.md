# 后端与存储

- 本项目业务后端只使用 CloudBase（上海环境 `ycx-d0gvm56pa0e15ba9d`）。数据库、账号 RPC、会话、学习同步和上传媒体统一通过 `src/lib/cloudbase.js` 的 `database` 客户端。
- 不得引入 Supabase SDK、连接地址、密钥或自动回退连接。缺失 CloudBase 配置时应明确报错。
- 历史迁移 SQL 和私有备份仅作归档，不表示仍在使用旧服务。网页默认发布到上海 CloudBase 静态托管：`npm run cloudbase:deploy`（构建目录 `dist-cloudbase`）；旧 Cloudflare 发布命令保留，切换 DNS 须有用户明确指令。绘本媒体通过 CloudBase 存储入口读取。本机登录、学习缓存、待同步答案、习题草稿及绘本进度统一使用 `src/lib/browserStorage.js` 的 IndexedDB 存储；Web Storage 仅允许旧数据只读迁移，不得新增写入。入口必须等待 `browserStorage.ready()`，关键保存必须等待事务提交。
- 修改后端连接或发布配置后，运行 `npm run test:cloudbase-only`，确认发布包不包含旧服务连接。

# 练习模块开发入口

涉及练习题、题库或模块编排时，先阅读 `docs/exercise-authoring.md`。

- 只加题目：按 `public/exercise-templates/questions.schema.json` 编写 v1 JSON，参考同目录 `questions.example.json`；不要为新题改组件或判分逻辑。
- 交付前运行 `node scripts/validate-exercise-file.mjs <文件路径>`。
- 同时设计预学卡和今日题目时，使用 `public/exercise-templates/daily-exercise-package.schema.json`、同目录示例与 `ai-daily-exercise-prompt.txt`；完整包经 `validateDailyExercisePackage` 和 `importDailyExercisePackage` 导入，内部复用 `importExercises`。
- 每个模块对应知识点，可以混合题型；现有 `exercise_sets` 即模块。
- 所有题目通过 `validateExerciseRows` 和 `importExercises` 入口导入。存储须使用 `exerciseTypes.js` 的编解码，不能直接假设数据库 `question_type` 就是界面题型。
- 修改框架后运行 `test:exercise-framework`、`test:exercises`、`test:exercise-bkt`、`test:daily-exercises`；交互改动运行 `test:exercise-framework-ui` 并检查截图。
- 浏览器测试使用拦截的内存数据；不要把测试题目写入用户线上题库。

# 绘本文本补录入口

- 补绘本英文、中文或点读区域时，先读 `reader-content/AI补录说明.md`。83 本模板在 `reader-content/templates/`，图片由模板中的 `imagePath` 指定；只补用户指定的内容，不改原音、分段时间和各级 ID。
- 用 `npm run reader:content:check -- <JSON文件或目录>` 校验，再用 `npm run reader:content:import -- <JSON文件或目录>` 导入；不要直接修改远端媒体库。导入内容独立保存在 `public/raz-reader/content/`，构建后随网站发布。
- 修改阅读交互后运行 `npm run build:reader` 和 `npm run test:reader-reading-ui`，检查手机截图。该测试拦截评分、保存及远端媒体请求，不写用户线上学习数据。修改共用评分组件后还需运行 `npm run test:readaloud-ui`。
