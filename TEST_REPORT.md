# 测试报告

版本为 0.8.0。自动化使用独立测试配置与 390px 窄屏。浏览器测试拦截测试练习 URL 和 DeepSeek 请求，分别提供本地 HTML 夹具及可验证的 API 响应。发行扩展包含实际 DOM 识题和网络请求代码。

| 验证项 | 结果 |
|---|---|
| Node.js 24.22.3 | 11 项通过，包含跨题库加入与移动、知识点自动关联、Word 排版和数据恢复。 |
| Google Chrome 158.0.8127.37 | 通过。开启开发者模式，用 DevTools Protocol 加载同一未打包扩展，通过浏览器端到端流程。 |
| Chromium | 通过。同一未打包扩展通过浏览器端到端流程。 |
| Microsoft Edge | 测试浏览器启动失败，本版未完成 Edge 端到端验证。 |
| 界面按钮 | 窄屏检查通过。智能识题先显示题目再显示答案。题库列表显示答案并保留一个详情入口，从第 2 页打开详情再返回会恢复搜索、勾选和滚动位置。 |
| 页面识题 | 测试覆盖单选、填空、动态插入简答题、题图、数学标记及表格。隐藏答案和用户输入值未进入 AI 请求。 |
| MOOC 考试 | 核对真实新版试卷的 75 个题目容器及只读选项。夹具覆盖旧版回顾和新版「等待成绩公布」页面、考试进行中暂停识题，以及已选选项不会被标为官方答案。 |
| 学习通章节测验 | 核对真实批阅页的可见选项结构。夹具覆盖三层嵌套、有辅助技术隐藏标记的可见选项，以及真正隐藏的选项仍被排除。 |
| DeepSeek 兼容协议 | 测试覆盖配置保存、连通性、自动出答案、视觉输入、手动点击生成解析、HTTP 503 失败及重试。此项使用模拟响应。 |
| 题库及知识点 | 浏览器测试覆盖自动归类、组合筛选、选中本页、批量加入和移动、JSON 备份及副本导入。 |
| Word 入口 | 从题库页面一键下载当前题库，或进入自定义导出并生成 Word。 |
| Word | 默认与自定义导出均检查无段落同页控制属性、列表编号、软换行和网页隐形字符。用实际旧导出里的三道题生成新版默认与自定义文档。默认导出仍与参考 Word 核对页设和六种段落角色。 |
| 答题页面只读 | 练习夹具记录到 0 次 click、input、change、submit 事件。原页面单选按钮状态和输入框值通过断言。 |

## 未覆盖的验收

- 已登录学习通页面中运行修订后的扩展。该场景的端到端验证使用本地夹具。

- 修订后的扩展在已登录的真实课程页中的端到端运行。平台的切屏计数不在自动化测试范围内。
- 使用真实 DeepSeek API Key 的模型推理及计费，测试环境未配置实际密钥。
- 启用目录的自定义模板在 Word 桌面版更新目录后的版式。

## 复现

```powershell
$env:MOOC_TEST_ARTIFACTS='.audit/test-output'
node --test tests/core.test.mjs
```

浏览器测试使用 Playwright Core 1.65.1。可将该 npm 包安装至自选测试目录，将 `MOOC_PLAYWRIGHT` 指向其 `index.mjs`。脚本默认也接受项目内的 `.audit/playwright/package/index.mjs`。运行前可用 Playwright CLI 安装 Chromium 测试浏览器，或直接使用已安装的 Chrome、Edge。所有浏览器数据写入项目内新建的测试配置目录。

```powershell
node tests/browser.mjs chrome
node tests/browser.mjs msedge
node tests/browser.mjs chromium
python tests/check_word.py .audit/test-output/core.docx .audit/test-output/chrome.docx .audit/test-output/msedge.docx .audit/test-output/chromium.docx
```
