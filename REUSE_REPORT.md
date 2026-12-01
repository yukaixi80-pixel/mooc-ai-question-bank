# 开源项目复用分析

v0.7.0 的学习通适配参考了 [chaoxing-question-exporter](https://github.com/suyu-ops/chaoxing-question-exporter) 和 [chaoxing-work-export](https://github.com/chenhuilin2/chaoxing-work-export) 公布的题面 DOM 选择器。扩展沿用自身的只读解析器，添加了学习通页面选择器和可见答案校验。

## 题库交互参考

2026-12-01 查询 GitHub 的 Star 数据。按相关性选取桌面复习工具和题库管理系统，Star 仅用于比较项目关注度。

| 项目 | Star | 参考做法 |
|---|---:|---|
| [Anki](https://github.com/ankitects/anki) | 33,144 | 浏览器把筛选与已选题的操作分开，支持批量换牌组。[官方手册](https://docs.ankiweb.net/browsing.html) |
| [CompetitiveProgrammingQuestionBank](https://github.com/smv1999/CompetitiveProgrammingQuestionBank) | 1,282 | 主要按主题提供题目和题解资源，作为静态题库的对照。 |
| [math-question-bank](https://github.com/JudgePeach/math-question-bank) | 434 | 支持按来源、关键词和知识点组合筛选，区分全选本页与筛选结果。 |
| [QuestionBank](https://github.com/gygy-open/question-bank) | 100 | 支持多条件筛选、批量操作和知识点关联。 |

本扩展增加了题型、来源、状态和知识点组合筛选，区分本页与全部筛选结果的选题范围。批量加入或移至题库沿用现有共享题目记录，保留该题的答案、解析和知识点。

核对日期为 2026-11-30。以下结论来自 GitHub 源码快照、提交记录和许可证文件。四个指定仓库均成功拉取。

| 来源项目 | 实际检查的模块 | 复用方式 | 许可证 | 本项目处理 |
|---|---|---|---|---|
| [Amazingusb/AI-Quiz-Assistant @ 48777cf](https://github.com/Amazingusb/AI-Quiz-Assistant/tree/48777cf87f8be79713c627a826eea0533acf9e97) | `xxt/manifest.json`、`background/service-worker.js`、两个内容脚本、LICENSE、提交记录。仓库没有 package.json 或测试目录。 | 修改复用 OpenAI 兼容请求模块 | MIT | 保留 chat completions 请求结构。改用本地设置、自定义 HTTPS 域名授权、超时、结构化返回验证与无跳转请求。排除上游主世界注入、表单写入、站内浮层、同步密钥、密钥前缀日志。 |
| [LakshanWanniarachchi/quiz_helper @ 4059e86](https://github.com/LakshanWanniarachchi/quiz_helper/tree/4059e86b4adf5154c9b730eea8996ca7618666bd) | manifest、background、content、popup、options 的源码与提交。未找到许可证、package.json 或测试文件。 | 参考交互设计 | 未找到明确分发授权 | 研究了弹窗到当前标签页的扫描消息、供应商调用解耦。其答案面板和选项标记仍注入原页面，本扩展采用原生侧栏。 |
| [kieugiathinhphat/quizvault-eduquiz @ f6fc53b](https://github.com/kieugiathinhphat/quizvault-eduquiz/tree/f6fc53b58a5348062ccdacf23b7e2e3274e47fcd) | manifest、package、LICENSE、service worker、内容桥接、捕获入口、model、exporters、sanitize 和 model 测试。 | 直接复用 JSON 序列器，参考模型和导出设计 | MIT | 原样提取无依赖的 `toJson`。实现适配中国大学 MOOC 的统一模型和跨题库去重，改用 IndexedDB。排除 EduQuiz 请求捕获及主世界脚本。 |
| [tronicum/inkpour @ 3d315a9](https://github.com/tronicum/inkpour/tree/3d315a91bbc9c3b244869d796fc2ad0071e74ac2) | manifest、package、LICENSE、background、popup、`src/utils.js` 的 buildDocx/ZIP 和 jsdom 的 DOCX 测试。 | 参考 DOCX 内容和测试设计 | AGPL-3.0-or-later | 该快照含 DOCX 代码。直接引入将带来 AGPL 分发及对应源码义务，本项目将 Word 排版独立实现，并选用 MIT docx 库。 |
| [whoisyanhaoooo/ZJU-mooc-assistant @ 45ea0a8](https://github.com/whoisyanhaoooo/ZJU-mooc-assistant/tree/45ea0a8627d98838ef3b0455b53739ee3815dff1) | `docs/icourse163.md`、`host/mooc.mjs` 的 DOM 识题结构、LICENSE。 | 补充 DOM 结构资料 | GPL-3.0 | 参考题块类名和控件结构。按可见 DOM 独立实现适配器。 |
| [dolanmiu/docx 9.16.2](https://www.npmjs.com/package/docx/v/9.16.2) | npm 发布包的许可证、原生浏览器 ESM bundle、依赖与类型声明。 | 直接使用浏览器 ESM bundle | MIT | 原样分发官方 bundle，在扩展内生成 OOXML。 |

Amazingusb 最后检查的提交是 2026-07-13 的文档修订。它在 manifest 中列出 icourse163.org，但实际答题脚本采用超星专有选择器和通用回退，未找到独立中国大学 MOOC 适配器。因此选其 MV3 和 API 请求为整合基础，不继承它的答题脚本。Quiz Helper 检查到的默认分支只有 2026-07-04 的初始提交。QuizVault 默认分支的公开 1.0.0 源码来自 2026-08-11 的提交。Inkpour 的 2026-11-19 快照包含 0.4.35.3 及 DOCX 入口。

扩展脚本运行在隔离世界，通过标签页消息返回结构化题目。扩展页面发起 API 请求并读写 IndexedDB。题目、题库、知识点、解析、模板和队列保存在一个事务内可更新的工作区记录中。API Key 和界面设置保存在只供受信任扩展上下文访问的 `chrome.storage.local`。
