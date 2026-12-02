import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { chromium } = await import(pathToFileURL(resolve(process.env.MOOC_PLAYWRIGHT || ".audit/playwright/package/index.mjs")));
const fixture = await readFile(new URL("./fixture.html", import.meta.url), "utf8");
const extensionPath = resolve("extension");
const channel = process.argv[2] || "chromium";
const profile = resolve(".audit/profiles", channel + "-" + Date.now());
await mkdir(profile, { recursive: true });
const context = await chromium.launchPersistentContext(profile, {
  channel, headless: true, ignoreDefaultArgs: ["--disable-extensions"],
  args: [
    "--enable-unsafe-extension-debugging", "--no-first-run",
    ...(channel === "chrome" ? [] : ["--load-extension=" + extensionPath, "--disable-extensions-except=" + extensionPath])
  ]
});

try {
  let worker = context.serviceWorkers().find(candidate => candidate.url().endsWith("/worker.js"));
  const cdp = await context.browser()?.newBrowserCDPSession();
  let id = worker ? new URL(worker.url()).hostname : "";
  if (!worker) {
    try {
      if (!cdp) throw new Error("browser-level session unavailable");
      const extensions = await context.newPage();
      await extensions.goto("chrome://extensions/");
      const developerMode = extensions.locator("#devMode");
      if (await developerMode.getAttribute("aria-pressed") !== "true") await developerMode.click();
      const loaded = await cdp.send("Extensions.loadUnpacked", { path: extensionPath });
      id = loaded.id;
      await extensions.close();
    } catch (error) { console.log("CDP unpacked extension loading:", error.message); }
    if (!id) {
      worker = context.serviceWorkers().find(candidate => candidate.url().endsWith("/worker.js")) ??
        await context.waitForEvent("serviceworker", { timeout: 8000 });
      id = new URL(worker.url()).hostname;
    }
  }
  const host = "https://www.icourse163.org";
  await context.route(host + "/learn/mock**", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: fixture }));
  let answers = 0;
  let explanationRequests = 0;
  let releaseFirstAnswer;
  const firstAnswer = new Promise(resolve => { releaseFirstAnswer = resolve; });
  let failNextExplanation = false;
  await context.route("https://api.deepseek.com/chat/completions", async route => {
    const request = route.request();
    assert.equal(request.headers().authorization, "Bearer local-test-key");
    assert.equal(request.headers().cookie, undefined);
    const input = request.postDataJSON();
    const prompt = input.messages[0].content;
    const payload = input.messages[1].content;
    if (prompt.includes("字符串 explanation")) explanationRequests++;
    assert.ok(!JSON.stringify(payload).includes("未触碰"));
    assert.ok(!JSON.stringify(payload).includes("不应采集"));
    assert.ok(!JSON.stringify(payload).includes("进行中考试题面"));
    assert.ok(!JSON.stringify(payload).includes("（1分）"));
    if (!prompt.includes("连通性") && !prompt.includes('{"ok":true}') && JSON.stringify(payload).includes("独立事件")) {
      assert.ok(Array.isArray(payload) && payload.some(item => item.type === "image_url"));
      if (!prompt.includes("字符串 explanation")) await firstAnswer;
    }
    if (failNextExplanation && prompt.includes("字符串 explanation")) {
      failNextExplanation = false;
      await route.fulfill({ status: 503, body: "test unavailable" });
      return;
    }
    const content = prompt.includes('{"ok":true}') ? { ok: true } : prompt.includes("字符串 explanation")
      ? { explanation: "独立事件联合概率等于概率乘积。", steps: "运用独立性。", pitfalls: "不要混淆互斥。", formulas: ["P(AB)=P(A)P(B)"] }
      : JSON.stringify(payload).includes("方差为 0")
        ? { questionType: "fill_blank", answer: "常数", answerContent: "一个常数", confidence: 0.94,
          reasoning: "零方差。", knowledgePoints: ["方差"], uncertain: false }
      : JSON.stringify(payload).includes("动态简答题")
        ? { questionType: "short_answer", answer: "示例", answerContent: "示例", confidence: 0.9,
          reasoning: "夹具答案。", knowledgePoints: [], uncertain: false }
      : { questionType: "single_choice", answer: "B", answerContent: "概率相乘", confidence: 0.96,
        reasoning: "独立性的定义。", knowledgePoints: ["独立事件"], uncertain: false };
    answers++;
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(content) } }] } });
  });
  const mooc = context.pages()[0] ?? await context.newPage();
  await mooc.goto(host + "/learn/mock?tid=321&token=secret");
  await mooc.evaluate(() => {
    window.mutations = 0;
    for (const event of ["input", "change", "click", "submit"]) document.addEventListener(event, () => window.mutations++);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.setViewportSize({ width: 390, height: 830 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") console.log("browser:", message.text()); });
  await page.goto("chrome-extension://" + id + "/index.html#settings");
  try { await page.getByLabel("API Key", { exact: true }).fill("local-test-key"); }
  catch (error) { console.log(await page.locator("body").innerText(), errors); throw error; }
  await page.getByRole("button", { name: "保存配置" }).click();
  await page.getByText("配置已保存。", { exact: true }).waitFor();
  await page.getByRole("button", { name: "测试连通性" }).click();
  await page.getByText("API 连通性测试通过。", { exact: true }).waitFor();
  await page.evaluate(async () => { await chrome.runtime.sendMessage({ type: "TEST_WAKE" }).catch(() => {}); });
  worker = context.serviceWorkers().find(candidate => candidate.url().includes(id)) ?? worker;
  const iconResult = worker ? await worker.evaluate(() => chrome.sidePanel.getPanelBehavior())
    : await page.evaluate(() => chrome.sidePanel.getPanelBehavior());
  assert.equal(iconResult.openPanelOnActionClick, true);
  const extensionName = "学习通·MOOC题库";
  assert.equal(await page.title(), extensionName);
  assert.equal(await page.evaluate(() => chrome.runtime.getManifest().name), extensionName);
  assert.equal(await page.locator(".brand strong").textContent(), extensionName);
  await page.getByRole("link", { name: "题库管理", exact: true }).click();
  await page.getByLabel("当前题库").waitFor();
  assert.deepEqual(await page.getByLabel("当前题库").locator("option").allTextContents(), ["默认题库"]);
  await page.getByText("题库管理与备份", { exact: true }).click();
  await page.getByText("新建题库", { exact: true }).click();
  const newBankForm = page.locator('details:has(> summary:text-is("新建题库"))');
  await newBankForm.getByLabel("题库名称").fill("概率论");
  await newBankForm.getByRole("button", { name: "保存题库", exact: true }).click();
  await page.getByText("题库已保存。", { exact: true }).waitFor();

  await page.getByRole("link", { name: "智能识题" }).click();
  await page.locator("p.question").filter({ hasText: "独立事件 A 与 B 满足什么关系" }).waitFor();
  await page.getByText("1 / 2", { exact: true }).waitFor();
  await page.locator("h1").click();
  await mooc.evaluate(() => {
    const late = document.createElement("section");
    late.className = "question-item";
    late.innerHTML = '<p class="j-title">动态简答题</p><textarea aria-label="作答"></textarea>';
    document.querySelector("main").append(late);
  });
  await page.getByText("1 / 3", { exact: true }).waitFor();
  await page.getByText("正在生成 AI 答案", { exact: true }).waitFor();
  assert.equal(explanationRequests, 0);
  await page.getByText("选择或新建题库", { exact: true }).click();
  await page.getByRole("checkbox", { name: "概率论", exact: true }).check();
  await page.getByRole("button", { name: "保存此题" }).click();
  await page.getByText("已保存 1 道题", { exact: false }).waitFor();
  releaseFirstAnswer();
  await page.getByText("B. 概率相乘", { exact: true }).waitFor();
  await page.getByText("模型置信度 96%", { exact: true }).waitFor();
  assert.deepEqual(await page.locator("#view > section > h2").allTextContents(), ["题目", "答案与解析"]);
  assert.equal(await page.getByLabel("选择题目", { exact: true }).count(), 0);
  assert.ok(await page.locator(".study-mascot").evaluate(image => image.complete && image.naturalWidth > 0));
  await page.getByRole("button", { name: "重新扫描" }).click();
  await page.getByText("已扫描 3 道题。", { exact: true }).waitFor();
  assert.equal(explanationRequests, 0);
  await page.getByRole("button", { name: "生成详细解析", exact: true }).click();
  await page.getByText("独立事件联合概率等于概率乘积。", { exact: true }).waitFor();
  assert.deepEqual(await mooc.evaluate(() => ({
    mutations: window.mutations, checked: document.querySelectorAll("input:checked").length,
    value: document.querySelector("input[type=text]").value
  })), { mutations: 0, checked: 0, value: "未触碰" });

  await page.getByRole("link", { name: "题库管理", exact: true }).click();
  await page.locator(".bank-question .question").filter({ hasText: "独立事件 A 与 B 满足什么关系" }).waitFor();
  await page.locator(".bank-option").filter({ hasText: "概率相乘" }).waitFor();
  await page.locator(".bank-answer").getByText("答案 B", { exact: true }).waitFor();
  assert.equal(await page.locator(".bank-answer a").count(), 1);
  await page.getByRole("link", { name: /查看详情 · 独立事件 A/ }).click();
  await page.getByRole("heading", { name: "题目详情", exact: true }).waitFor();
  await page.getByRole("img", { name: "概率示意图" }).waitFor();
  await page.locator("select[multiple]").filter({ has: page.locator("option", { hasText: "独立事件" }) }).waitFor();
  assert.equal(await page.locator("select[multiple] option:checked").textContent(), "独立事件");
  await page.getByRole("link", { name: "返回", exact: false }).click();
  await page.getByRole("heading", { name: "题库管理", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "导出所选题目为 Word" }).count(), 0);
  await page.getByRole("checkbox", { name: /选择 独立事件 A/ }).check();
  await page.getByRole("button", { name: "取消选择" }).click();
  assert.equal(await page.getByRole("button", { name: "导出所选题目为 Word" }).count(), 0);
  const quickExport = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出当前题库为 Word" }).click();
  const standardFile = await quickExport;
  assert.match(standardFile.suggestedFilename(), /\.docx$/);
  await mkdir(".audit/test-output", { recursive: true });
  await standardFile.saveAs(".audit/test-output/" + channel + "-reference-style.docx");
  if (process.env.MOOC_UI_SHOT) await page.screenshot({ path: process.env.MOOC_UI_SHOT, fullPage: true });
  await page.getByRole("link", { name: "知识点", exact: true }).click();
  await page.getByRole("link", { name: "独立事件", exact: true }).click();
  await page.getByRole("heading", { name: "关联题目" }).waitFor();
  await page.getByRole("link", { name: "解析中心" }).click();
  await page.getByLabel("仅处理还没有解析的题目").uncheck();
  await page.getByRole("button", { name: "加入队列并开始" }).click();
  await page.getByText("完成", { exact: true }).waitFor();
  await page.getByRole("link", { name: "题库管理" }).click();
  await page.getByRole("link", { name: "自定义 Word 导出" }).click();
  await page.getByText("筛选知识点", { exact: true }).click();
  await page.getByLabel("按知识点分组").check();
  await page.getByText("版式与模板选项", { exact: true }).click();
  await page.getByLabel("简洁解析", { exact: true }).check();
  await page.getByLabel("封面", { exact: true }).check();
  await page.getByLabel("目录", { exact: true }).check();
  await page.getByLabel("页码", { exact: true }).check();
  await page.getByLabel("页眉", { exact: true }).fill("复习讲义");
  await page.getByLabel("自定义模板名称").fill("复习材料");
  await page.getByRole("button", { name: "保存为自定义模板" }).click();
  await page.getByText("模板已保存。", { exact: true }).waitFor();
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "生成 Word 文档" }).click();
  const file = await exported;
  assert.match(file.suggestedFilename(), /\.docx$/);
  await mkdir(".audit/test-output", { recursive: true });
  await file.saveAs(".audit/test-output/" + channel + ".docx");

  await page.getByRole("link", { name: "解析中心" }).click();
  await page.getByLabel("仅处理还没有解析的题目").uncheck();
  failNextExplanation = true;
  await page.getByRole("button", { name: "加入队列并开始" }).click();
  await page.getByText("API 返回 HTTP 503", { exact: true }).waitFor();
  await page.getByRole("button", { name: "重试失败项" }).click();
  await page.getByText("完成", { exact: true }).waitFor();

  await page.getByRole("link", { name: "题库管理" }).click();
  await page.getByLabel("当前题库").selectOption({ label: "概率论" });
  await page.getByRole("link", { name: /查看详情 · 独立事件 A/ }).waitFor();
  await page.getByText("题库管理与备份", { exact: true }).click();
  await page.getByText("导入、导出与备份", { exact: true }).click();
  const jsonExport = page.waitForEvent("download");
  await page.getByRole("button", { name: "备份全部数据" }).click();
  const jsonPath = await (await jsonExport).path();
  const jsonText = await readFile(jsonPath, "utf8");
  assert.ok(!jsonText.includes("local-test-key"));
  assert.ok(!jsonText.includes("token=secret"));
  const json = JSON.parse(jsonText);
  assert.deepEqual(json.questions[0].bankIds, ["1", json.banks.find(bank => bank.name === "概率论").id]);
  assert.equal(json.topics[0].name, "独立事件");
  assert.equal(json.explanations.length, 1);
  await page.getByLabel("选择 JSON 文件").setInputFiles({
    name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
      ...json,
      banks: [...json.banks, { id: "pages", name: "分页验收", category: "", description: "" }],
      questions: [...json.questions, ...Array.from({ length: 22 }, (_, i) => ({
        ...json.questions[0], id: "paged-" + i, bankIds: ["pages"], topicIds: [],
        stem: "分页样题 " + String(i + 1).padStart(2, "0")
      }))]
    }))
  });
  await page.getByRole("button", { name: "导入 JSON" }).click();
  await page.getByText("导入完成。", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("当前题库").locator("option").count(), 5);
  await page.getByLabel("当前题库").selectOption({ label: "分页验收" });
  await page.getByText("第 1 / 3 页", { exact: true }).waitFor();
  await page.getByLabel("搜索题目").fill("分页样题");
  assert.equal(await page.locator(".bank-question").count(), 10);
  await page.getByRole("checkbox", { name: "选择 分页样题 01" }).check();
  await page.getByRole("button", { name: "下一页" }).click();
  await page.getByText("第 2 / 3 页", { exact: true }).waitFor();
  assert.equal(await page.getByText("22 道题 · 已选择 1 道", { exact: true }).count(), 1);
  assert.match(await page.locator(".bank-question").first().innerText(), /分页样题 11/);
  const secondPageDetail = page.getByRole("link", { name: "查看详情 · 分页样题 14", exact: true });
  await secondPageDetail.evaluate(link => link.scrollIntoView({ block: "center" }));
  const previousScroll = await page.evaluate(() => scrollY);
  assert.ok(previousScroll > 500);
  await secondPageDetail.click();
  await page.getByRole("heading", { name: "题目详情", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.getByRole("link", { name: "返回", exact: false }).click();
  await page.getByText("第 2 / 3 页", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("搜索题目").inputValue(), "分页样题");
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - previousScroll) <= 3);
  await page.getByRole("button", { name: "上一页" }).click();
  assert.ok(await page.getByRole("checkbox", { name: "选择 分页样题 01" }).isChecked());
  await page.getByLabel("每页题数").selectOption("20");
  assert.equal(await page.locator(".bank-question").count(), 20);
  await page.getByRole("button", { name: "下一页" }).click();
  assert.equal(await page.locator(".bank-question").count(), 2);
  await page.getByLabel("搜索题目").fill("分页样题 21");
  assert.equal(await page.locator(".bank-question").count(), 1);
  assert.equal(await page.getByRole("button", { name: "下一页" }).count(), 0);
  await page.getByText("筛选题目", { exact: true }).click();
  await page.getByLabel("题型", { exact: true }).selectOption("fill_blank");
  await page.getByText("没有符合筛选条件的题目。", { exact: true }).waitFor();
  await page.getByLabel("题型", { exact: true }).selectOption("single_choice");
  await page.getByLabel("状态", { exact: true }).selectOption("explanation");
  await page.getByLabel("来源", { exact: true }).selectOption("mooc");
  assert.equal(await page.locator(".bank-question").count(), 1);
  await page.getByRole("button", { name: "取消选择" }).click();
  await page.getByRole("button", { name: "选中本页" }).click();
  await page.getByText("整理所选题目", { exact: true }).click();
  await page.getByLabel("批量操作的目标题库").selectOption("1");
  await page.getByRole("button", { name: "加入目标题库" }).click();
  await page.getByText("已加入另一题库：1 道题。", { exact: true }).waitFor();
  await page.getByRole("button", { name: "移至目标题库" }).click();
  await page.getByText("已移至另一题库：1 道题。", { exact: true }).waitFor();
  assert.equal(await page.locator(".bank-question").count(), 0);
  await page.getByLabel("当前题库").selectOption("1");
  await page.getByLabel("搜索题目").fill("分页样题 21");
  await page.locator(".bank-question .question").filter({ hasText: "分页样题 21" }).waitFor();

  await context.route(host + "/learn/mock-exam**", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <main>
      <h1>课程考试</h1>
      <button>交卷</button>
      <section class="question-item"><h3 class="question-title">进行中考试题面</h3></section>
    </main>`
  }));
  await mooc.goto(host + "/learn/mock-exam#/learn/examObject?id=321");
  await page.getByRole("link", { name: "智能识题", exact: true }).click();
  await page.getByText(/考试页面已暂停识题/).waitFor();
  assert.equal(await page.getByRole("button", { name: "重新扫描" }).count(), 0);
  assert.equal(await page.getByText("进行中考试题面").count(), 0);
  await mooc.evaluate(() => {
    document.querySelector("main").innerHTML = `
      <h1>试卷回顾</h1>
      <div class="exam-result">
        <article class="question-block">
          <h3>1. 下列哪项是可再生能源？</h3>
          <ul class="option-list"><li>A、太阳能</li><li>B、煤</li></ul>
          <div class="my-answer">不应采集</div>
          <div class="j-correctAnswer">正确答案：A</div>
        </article>
        <fieldset><legend>2. 简答题</legend><p class="question-content">简述太阳能的用途。</p></fieldset>
        <article hidden class="question-block"><h3>隐藏试题</h3></article>
      </div>`;
  });
  await page.locator(".scan-toolbar").getByText("下列哪项是可再生能源？", { exact: true }).waitFor();
  await page.getByText("1 / 2", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .option").getByText("太阳能", { exact: true }).waitFor();
  await page.locator("#scan-answer").getByText("官方公布", { exact: true }).waitFor();
  assert.equal(await page.getByText("不应采集").count(), 0);
  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("简述太阳能的用途。", { exact: true }).waitFor();

  const newExam = "https://icourse163.org/mooc/main/newExam?eid=321";
  await context.route(newExam, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `
    <div class="index-module__newExamBody__fixture">
      <header><h1>期中考试</h1><span>正在答题</span></header>
      <main class="index-module__examMainColumn__fixture">
        <div id="123456" class="index-module__moocQuestionContainer__fixture index-module__examQuestion__fixture">
          <div class="index-module__questionBaseInfo__fixture">
            <span class="index-module__index__fixture">1.</span><span class="ant-tag">单选</span><span>(1分)</span>
          </div>
          <div class="index-module__questionInfo__fixture"><p>进行中考试题面</p></div>
          <div class="index-module__optionBody__fixture"><label><input type="radio"></label><span>A.</span><span>北方</span></div>
          <div class="index-module__optionBody__fixture"><label><input type="radio" checked></label><span>B.</span><span>南方</span></div>
        </div>
      </main>
    </div>` }));
  await page.getByRole("link", { name: "题库管理", exact: true }).click();
  await mooc.goto(newExam);
  await page.getByRole("link", { name: "智能识题", exact: true }).click();
  await page.getByText(/考试页面已暂停识题/).waitFor();
  await mooc.evaluate(() => {
    document.querySelector('[class*="__newExamBody__"]').classList.add("index-module__examResultLayout__fixture");
    document.querySelector("header span").textContent = "等待成绩公布...";
    document.querySelector('[class*="__questionInfo__"] p').textContent = "请选择正确的方向。";
  });
  const newExamStillActive = await page.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    return chrome.tabs.sendMessage(tab.id, { type: "MOOC_SCAN" }, { frameId: 0 });
  }, newExam.split("?")[0] + "*");
  assert.equal(newExamStillActive.examInProgress, true);
  assert.deepEqual(newExamStillActive.rows, []);
  await mooc.evaluate(() => {
    document.querySelectorAll("input").forEach(input => { input.disabled = true; });
  });
  await page.locator(".scan-toolbar").getByText("请选择正确的方向。", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .option").getByText("北方", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .option").getByText("南方", { exact: true }).waitFor();
  assert.equal(await page.locator("#scan-answer").getByText("官方公布", { exact: true }).count(), 0);
  await page.getByRole("link", { name: "题库管理", exact: true }).click();

  const cx = "https://mooc1.chaoxing.com";
  const cxFixture = await readFile(new URL("./chaoxing.html", import.meta.url), "utf8");
  await context.route(cx + "/work/mock**", route => route.fulfill({ contentType: "text/html; charset=utf-8",
    body: route.request().url().includes("/mock-chapter")
      ? '<iframe title="章节作业" src="/work/mock-wrapper"></iframe>'
      : route.request().url().includes("/mock-wrapper")
      ? '<iframe title="批阅结果" src="/work/mock-graded"></iframe>'
      : route.request().url().includes("/mock-graded") ? `
        <div class="TiMu newTiMu">
          <div class="Zy_TItle"><i class="fl">3</i><div class="font-cxsecret fontLabel qtContent"><span class="newZy_TItle">【多选题】</span>以下哪些说法符合题意？</div></div>
          <form><ul class="Zy_ulTop qtDetail" aria-hidden="true">
            <li><i>A、</i><a class="fl" aria-hidden="true">选项甲</a><span aria-hidden="true">不应采集</span></li>
            <li><i>B、</i><a class="fl" aria-hidden="true">选项乙</a></li>
            <li hidden><i>C、</i><a class="fl" aria-hidden="true">不应采集</a></li>
          </ul></form>
          <div class="newAnswerBx">我的答案：AB</div>
        </div>
        <div class="TiMu newTiMu">
          <div class="Zy_TItle"><i class="fl">4</i><div class="font-cxsecret fontLabel qtContent"><span class="newZy_TItle">【判断题】</span>两条直线相交于一点。</div></div>
          <div class="newAnswerBx">我的答案：对</div>
        </div>
        <section class="questionLi">
          <div class="qtContent">速度的国际单位是____。</div>
          <div class="blankList2"><textarea name="answerEditor5">不应采集</textarea></div>
        </section>
        <div class="stem_answer" typename="名词解释">
          <h3 class="stem">【名词解释】光伏效应</h3>
          <div class="subEditor"><p>不应采集</p></div>
        </div>
        <section class="questionLi">
          <h3 class="mark_name">选择两种可再生能源。</h3>
          <ul class="answerList multiChoice"><li>A、风能</li><li>B、水能</li></ul>
        </section>
        <div class="TiMu"><div class="qtContent font-cxsecret">&#xE101;&#xE102;</div></div>` : cxFixture
  }));
  await mooc.goto(cx + "/work/mock?workId=170&token=secret");
  await mooc.evaluate(() => {
    window.cxActions = 0;
    for (const type of ["input", "change", "click", "submit"]) document.addEventListener(type, () => window.cxActions++);
  });
  await page.getByRole("link", { name: "智能识题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("学习通练习应选哪项？", { exact: true }).waitFor();
  await page.getByText("1 / 7", { exact: true }).waitFor();
  await page.getByText(/已跳过 2 道使用专用字体/).waitFor();
  await page.getByText("B. 概率相乘", { exact: true }).waitFor();
  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("选择所有可能事件。", { exact: true }).waitFor();
  await page.locator("#scan-answer").getByText("官方公布", { exact: true }).waitFor();
  await page.locator("#scan-answer").getByText("AB", { exact: true }).waitFor();
  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("以下哪些说法符合题意？", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .pill").filter({ hasText: "多选题" }).waitFor();
  await page.locator(".scan-toolbar .option").getByText("选项甲", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .option").getByText("选项乙", { exact: true }).waitFor();
  assert.equal(await page.locator(".scan-toolbar .option").count(), 2);
  assert.equal(await page.getByText("不应采集").count(), 0);
  assert.equal(await page.locator("#scan-answer").getByText("官方公布", { exact: true }).count(), 0);
  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("两条直线相交于一点。", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .pill").filter({ hasText: "判断题" }).waitFor();
  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("速度的国际单位是____。", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .pill").filter({ hasText: /^填空题$/ }).waitFor();
  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("光伏效应", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .pill").filter({ hasText: /^简答题$/ }).waitFor();
  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await page.locator(".scan-toolbar").getByText("选择两种可再生能源。", { exact: true }).waitFor();
  await page.locator(".scan-toolbar .pill").filter({ hasText: /^多选题$/ }).waitFor();
  await page.locator(".scan-toolbar .option").getByText("水能", { exact: true }).waitFor();
  assert.equal(await mooc.evaluate(() => window.cxActions), 0);
  assert.ok(answers >= 3);
  assert.deepEqual(errors, []);
  console.log(channel + ": loaded MV3 and passed scan → AI → two banks → topic → batch explanation → DOCX");
} finally {
  await context.close();
}
