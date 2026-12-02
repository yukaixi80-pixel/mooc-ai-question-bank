# 学习通·MOOC题库

面向中国大学 MOOC 和学习通练习的 Chrome 与 Edge 扩展。侧栏读取练习页面，调用 DeepSeek 分析，用户在原页面自行作答，再把所需题目归档为可复习的本地题库。

全新安装初始只有「默认题库」，其他题库可按需新建。

## 安装

1. 解压发行 ZIP，保留其中的 `extension` 文件夹。源码仓库可以直接使用同名目录。
2. 在 Chrome 打开 `chrome://extensions/`，或在 Edge 打开 `edge://extensions/`。
3. 开启「开发者模式」，选择「加载已解压的扩展程序」，选择含 `manifest.json` 的 `extension` 目录。
4. 打开中国大学 MOOC 或学习通的作业、练习详情页。安装或升级前已经打开的页面需要刷新一次。点击扩展图标打开侧栏，也可从浏览器的扩展菜单将图标固定。
5. 在「设置」填入自己的 DeepSeek API Key，点击「测试连通性」，然后「保存配置」。默认使用 `https://api.deepseek.com` 和 `deepseek-flash`。同一配置页支持填写兼容的 HTTPS 接口和模型。

升级时，用新包的文件覆盖原来加载的 `extension` 目录，再在浏览器扩展页点击「重新加载」。保留原目录路径可继续访问已有题库和 API 设置。

## 使用

- 在「智能识题」打开练习后逐题自动生成 AI 答案。需要详细解析时点击「生成详细解析」。可以修订题干、选项、公式和题图，并单独记录用户确认、官方公布或第三方答案。
- 在侧栏上方点击「保存此题」或「保存全部」。默认保存到默认题库，也可展开「选择或新建题库」勾选多个目的题库。保存后可直接打开题库查看完整题干和选项。内容相同的题目共享编辑、解析和知识点，并保留不同的题库归属和来源。
- 在「题库管理」按名称、分类、题干和答案查找内容，也可以创建、合并、批量移出题目、备份 JSON 和恢复。导入为副本会保留当前题库。卸载扩展或更换浏览器前，可用「备份全部数据」迁移题库、解析、知识点和模板。API Key 请在目标浏览器重新填写。
- 存入题库时，AI 答案里的知识点会自动匹配已有条目，缺少的会自动创建。已保存但尚未归类的题目也可利用已有 AI 结果补齐。「知识点」显示三级层级和关联统计，题目详情仍可手动调整关联。
- 从题目详情生成单题解析，或在「解析中心」提交一批。暂停会在当前请求结束后生效。关闭窗口后，可在重新打开的解析中心继续。
- 在「题库管理」可一键导出当前题库，或勾选题目后导出所选题目。点击「自定义 Word 导出」可选择知识点、模板和版式。Word 中如果目录未即时刷新，选中目录并更新域。
- 默认「分类题库」模板套用参考 Word 的段落属性，按题型分组，连续编号。题号与干净的题干在一行起排，再接缩进选项、绿色答案和蓝色解析。旧题库里的 MOOC 网页题号、题型标签和分值也会在导出时清理。封面、目录等在「版式与模板选项」中调整。
- 题库默认每页 10 题，可切换为 5、10 或 20 题。翻页保留勾选，搜索和知识点筛选会返回第一页，导出整个题库仍包含全部页。
- 展开「筛选题目」可组合题型、来源、知识点和状态，例如查找学习通中缺详细解析的题目。可选中本页或全部筛选结果。选中后使用「整理所选题目」批量加入或移至目标题库，答案、解析和知识点一并保留。
- 智能识题先展示题目，再展示答案与解析，用「上一题」「下一题」切换。题库列表直接显示答案，点「查看详情」可看题图、公式和完整解析。「返回」可回到打开前的页码和滚动位置。
- Word「版式与模板选项」可独立勾选「简洁解析」和「详细解析」。简洁解析取自已保存答案的「判断依据」。

## 支持范围

- 智能识题读取中国大学 MOOC 和学习通已显示的题面、选项及明确公布的答案，支持同源 iframe 和异步更新。学习通适配常见的作业、章节测验和批阅布局。题面因专用字体而无法读取时，可从侧栏手动录入。题图支持 PNG、JPEG、GIF、WebP，无法读取的图片可手动上传。
- 中国大学 MOOC 考试请在交卷后打开平台提供的试卷详情，再使用智能识题。识别到正在进行的考试时，插件暂停扫描；考试期间请保持答题页焦点。
- Word 使用原生标题、表格、图像、目录和页码。公式以可编辑文字保留，具有 LaTeX 来源时保留 LaTeX 字符串。复杂 HTML 的精确样式、合并单元格和 Word 原生公式转换属于本版限制。
- 配置 API 后，智能识题会发送当前练习识别到的题目及已读取的图片。详细解析请求由你主动发起。置信度是模型自报分数。

## 源码和验证

- `extension/capture.js` 读取页面 DOM，`extension/app.js` 运行侧栏与管理界面，`extension/lib` 提供 AI、IndexedDB 和 DOCX 模块。
- 在项目根目录运行 `node --test tests/core.test.mjs`。扩展本身无需 Node、npm、构建步骤或额外下载。
- [复用分析](REUSE_REPORT.md) · [第三方声明](extension/THIRD_PARTY_NOTICES.md) · [测试报告](TEST_REPORT.md) · [安全审查](SECURITY_REVIEW.md)

## 界面插画

`extension/assets/study-mascot.png` 由内置 ImageGen 生成。生成提示词如下。

> Generate a transparent-background wide decorative banner asset for a Chinese study browser extension, no lettering anywhere. One compact cluster of original anime-style study mascots on center-right: a tiny expressive lavender rabbit librarian with large floppy ears holding an open book, a little cream-colored star companion, two stacked books and small orbiting sparkles. Hand-drawn Japanese animation cel illustration, polished soft violet and warm peach palette, clean outline, minimal small details, charming but sophisticated, clear silhouette when displayed just 105 pixels tall. Transparent canvas around it and all edges clean, no background scene, no text, no logo.
