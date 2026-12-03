# 讯飞 ISE 最小代理

环境固定为 `ycx-d0gvm56pa0e15ba9d`（上海），Event 函数 `study-ise`，Nodejs20.19，入口 `index.main`，超时 100 秒。浏览器通过原 CloudBase HTTP API `/v1/functions/study-ise` 调用。

在腾讯云 CloudBase 控制台 → 原环境 → 云函数 → study-ise → 函数配置 → 环境变量，保留已有配置并添加：

| 名称 | 来源 |
| --- | --- |
| `ISE_APP_ID` | 讯飞开放平台 → 控制台 → 创建/选择 WebAPI 应用 → 语音评测（流式版）→ APPID |
| `ISE_API_KEY` | 同一应用、同一服务的 APIKey |
| `ISE_API_SECRET` | 同一应用、同一服务的 APISecret |
| `CLOUDBASE_ENV_ID` | 已部署为原环境 ID，请保留 |
| `PUBLISHABLE_KEY` | 已部署为现有 CloudBase 发布密钥，用于调用原会话校验 RPC，请保留 |

密钥不要加 `VITE_` 前缀、不要放进题包、仓库、浏览器或截图。修改配置后点击学生界面的「重新检查评分服务」。用户不需要提供明文密钥给开发者。

状态检查公开只返回是否配置。评测入口先使用原 `get_study_growth_since` RPC 验证学习会话，再访问讯飞，不使用浏览器传来的用户名作为鉴权依据。当前函数安全规则只为 `study-ise` 增加 `invoke: true`，其余函数保留原通配规则；代理内部负责原应用账号的鉴权。网关仅为 POST `/v1/functions/study-ise` 添加允许规则。

录音由前端 MediaRecorder 捕获，AudioContext 解码、混为单声道并重采样至 16kHz，输出 16-bit little-endian PCM。代理仅接受 0.6–60 秒音频和最多 100 个英文单词。音标使用对应词评分。英文引擎参数 `ent=en_vip`（应用语言 `en_us`），单词为 `read_word`，句子为 `read_sentence`；参考文本分别加 BOM + `[word]\n` / `[content]\n`。完整录音按 40ms / 5120 字节发送，约四倍音频速度；连接就绪即发首包，末包后立即发送结束标记，返回 status=2 才接受结果。不删除静音、不修改样本或评测参数。分包低于官方 19200 字节上限，选择经过真实单词、句子总分及逐词分数对照的保守大小。请求百分制完整结果，缺失分数、拒评、断线、超时或错误都不伪造分数。

朗读复用有道词典音频，中文词语使用同一入口的中文发音；整段音频不可用时采用词典分词发音（中文词不可用再分字），仍不可用的段明确显示“暂无朗读音频”，不使用浏览器语音合成。分词/分字音频不保证自然整句语调。播放器复用同一音频实例，避免连续词语耗尽解码器。所有层次都支持停止，失败会显示提示，不依赖 ISE 密钥。

评分后浏览器通过原学习档案增量保存路径写 `days[学习日].pronunciationRecords[id]`，不修改表结构，不把评测分数接入习题判分或调度。保存失败保留真实结果并提供重试，不重新调用收费接口。原有录音作答/上传/提交流程继续可用。

重新上传代码请只更新此函数代码，保留云端环境变量；依赖版本由本目录 package-lock.json 锁定。不要用空环境变量覆盖用户后来配置的 ISE 密钥。

验证命令：

```powershell
node scripts/test-ise-proxy.mjs
node scripts/test-readaloud-config.mjs
node scripts/test-readaloud-browser.mjs
node scripts/test-readaloud-audio-browser.mjs --headed --channel=chrome
node --env-file=.env.local scripts/verify-ise-live.mjs
```

离线/浏览器测试中的分数属于隔离测试响应，不能算真实讯飞联调。配置密钥后，须使用麦克风真实读一个单词和一个句子，并核对讯飞 sid、逐词分数、记录保存及家长平均分。

英文 `read_sentence` 的完整 XML 可将总分放在 `read_chapter` 节点；代理兼容这一官方返回格式，并继续对外保留请求类别 `read_sentence`。2026-10-29 的环境配置和真实接口联调结果见 [ISE 接通验收记录](../../../docs/validation/ise-config-20261029.md)。该次使用合成英文音频验证真实接口，未代替真人麦克风验收。

接口依据：[讯飞 ISE 官方文档](https://www.xfyun.cn/doc/Ise/IseAPI.html)。
