import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import test from "node:test";
import { complete, endpoint, validateAnswer } from "../extension/lib/ai.js";
import { associateAiTopics, backup, descendants, restore, saveQuestions, saveTopic, transferBankQuestions, updateTopicLinks } from "../extension/lib/db.js";
import { normalizeQuestion, preferred, questionStem, safeUrl, signature } from "../extension/lib/model.js";
import { makeWord, presets } from "../extension/lib/word.js";

const question = normalizeQuestion({
  stem: "独立事件 A 与 B 满足什么关系？",
  type: "single_choice", options: ["互斥", "P(AB) = P(A)P(B)"],
  formulas: ["P(A∩B) = P(A)P(B)"], tables: [[["事件", "概率"], ["A", "0.5"]]],
  url: "https://www.icourse163.org/learn/example?tid=123&accessToken=private#/learn/quiz?id=456&secret=private"
});
const modelAnswer = {
  questionType: "single_choice", answer: "b", answerContent: "模型虚构的选项", confidence: 0.92,
  reasoning: "按独立事件的定义。", knowledgePoints: ["独立性"], uncertain: false
};
const emptyBackup = {
  schema: "mooc-ai-question-bank/v1", banks: [{ id: "one", name: "练习" }, { id: "two", name: "复习" }],
  questions: [], topics: [], explanations: [], templates: []
};

test("only public numeric source IDs and safe routes survive normalization", () => {
  assert.equal(question.url, "https://www.icourse163.org/learn/example?tid=123#/learn/quiz?id=456");
  assert.equal(safeUrl("https://a:b@example.org", true), "");
  assert.equal(safeUrl("javascript:alert(0)"), "");
  assert.equal(safeUrl("https://example.org/chart.png?authorization=secret"), "https://example.org/chart.png");
});

test("AI answer validation checks choice letters and derives full text from original options", () => {
  const result = validateAnswer(modelAnswer, question);
  assert.equal(result.answer, "B");
  assert.equal(result.answerContent, "B. P(AB) = P(A)P(B)");
  assert.equal(result.uncertain, false);
  assert.equal(validateAnswer({ ...modelAnswer, confidence: 0.5 }, question).uncertain, true);
  assert.throws(() => validateAnswer({ ...modelAnswer, answer: "A,C" }, question), /不匹配/);
  assert.throws(() => validateAnswer({ ...modelAnswer, confidence: "0.92" }, question), /字段/);
  assert.throws(() => validateAnswer({ ...modelAnswer, questionType: "__proto__" }, question), /字段/);
});

test("API request uses the configured endpoint, no credential redirects and valid JSON only", async () => {
  const settings = { base: "https://api.deepseek.com/", model: "deepseek-flash", key: "test-token" };
  assert.equal(endpoint(settings).href, "https://api.deepseek.com/chat/completions");
  assert.equal(endpoint({ base: "https://example.org/v1" }).pathname, "/v1/chat/completions");
  assert.throws(() => endpoint({ base: "http://example.org/v1" }), /HTTPS/);
  const result = await complete(settings, [], async (url, opts) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(opts.headers.Authorization, "Bearer test-token");
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.redirect, "error");
    assert.equal(JSON.parse(opts.body).response_format.type, "json_object");
    return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
  });
  assert.equal(result.ok, true);
  await assert.rejects(complete(settings, [], async () => Response.json({
    choices: [{ finish_reason: "length", message: { content: "{}" } }]
  })), /截断/);
});

test("cross-bank deduplication, topic hierarchy, provenance and JSON restore", () => {
  const state = restore(emptyBackup);
  saveQuestions(state, [question], ["one"]);
  saveQuestions(state, [{ ...question, stem: question.stem + "  ", answers: [
    { origin: "ai", answer: "B", uncertain: false }, { origin: "user", answer: "B" }
  ] }], ["two"]);
  assert.equal(state.questions.length, 1);
  const [row] = state.questions;
  assert.deepEqual(row.bankIds, ["one", "two"]);
  assert.equal(preferred(row).origin, "user");
  assert.equal(row.sources[0].url, question.url);
  saveTopic(state, { id: "prob", parentId: "", name: "概率论" });
  saveTopic(state, { id: "event", parentId: "prob", name: "事件" });
  saveTopic(state, { id: "ind", parentId: "event", name: "独立性" });
  assert.throws(() => saveTopic(state, { id: "four", parentId: "ind", name: "第四级" }), /最多三级/);
  assert.throws(() => saveTopic(state, { id: "prob", parentId: "ind", name: "概率论" }), /循环/);
  assert.deepEqual([...descendants(state.topics, ["prob"])], ["prob", "event", "ind"]);
  row.topicIds.push("ind");
  state.explanations.push({ questionId: row.id, explanation: "由定义可知。" });
  const clone = restore(JSON.parse(JSON.stringify(backup(state, "two"))));
  assert.deepEqual(clone.questions[0].bankIds, ["two"]);
  assert.equal(signature(clone.questions[0]), signature(question));
  assert.equal(signature({ ...question, stem: question.stem + "\n\n事件\n概率\nA\n0.5" }), signature(question));
  assert.equal(clone.explanations[0].explanation, "由定义可知。");
  assert.throws(() => restore({ ...emptyBackup, topics: [null] }), /v1 JSON/);
});

test("default Word layout groups by type and uses compact answer and explanation styles", async () => {
  const multi = normalizeQuestion({ stem: "选择两个符合条件的事件。", type: "multiple_choice",
    options: ["事件甲", "事件乙", "事件丙"], answers: [{ origin: "user", answer: "A、C", answerContent: "甲和丙" }] });
  const judgment = normalizeQuestion({ stem: "独立事件也可能互斥。", type: "true_false", options: ["正确", "错误"],
    answers: [{ origin: "user", answer: "A" }] });
  const single = { ...question, stem: "1\n\n单选（1分）\n\n" + question.stem,
    answers: [{ origin: "user", answer: "B", answerContent: "概率相乘" }] };
  const { blob } = await makeWord({
    title: "概率论分类题库", questions: [{ ...judgment, id: "judgment" }, { ...single, id: "single" }, { ...multi, id: "multi" }],
    topics: [], explanations: [{ questionId: "single", explanation: "联合概率等于两个事件的概率之积。" }],
    template: presets[0]
  });
  if (process.env.MOOC_TEST_ARTIFACTS) {
    await mkdir(process.env.MOOC_TEST_ARTIFACTS, { recursive: true });
    await writeFile(process.env.MOOC_TEST_ARTIFACTS + "/reference-layout.docx", Buffer.from(await blob.arrayBuffer()));
  }
});

test("AI topic association reuses existing topics and keeps manual removals", () => {
  const state = restore(emptyBackup);
  saveTopic(state, { id: "existing", parentId: "", name: "概率  计算" });
  saveQuestions(state, [{ ...question, answers: [{ origin: "ai", answer: "B", knowledgePoints: ["概率 计算", "独立事件"] }] }], ["one"]);
  const [row] = state.questions;
  assert.deepEqual(state.topics.map(item => item.name), ["概率  计算", "独立事件"]);
  assert.deepEqual(row.topicIds, ["existing", state.topics[1].id]);
  updateTopicLinks(row, state.topics, ["existing"]);
  associateAiTopics(state, row);
  assert.deepEqual(row.topicIds, ["existing"]);
  const legacy = backup(state);
  legacy.questions[0].topicIds = [];
  assert.deepEqual(restore(legacy).questions[0].topicIds, ["existing"]);
});

test("bulk adding and moving preserve question identity and explanations", () => {
  const state = restore(emptyBackup);
  saveQuestions(state, [question], ["one"]);
  const [row] = state.questions;
  state.explanations.push({ questionId: row.id, explanation: "已有解析。" });
  const selected = new Set([row.id, "missing"]);
  assert.equal(transferBankQuestions(state, "one", "two", selected, false), 1);
  assert.equal(transferBankQuestions(state, "one", "two", selected, false), 0);
  assert.equal(transferBankQuestions(state, "one", "two", selected, true), 1);
  assert.deepEqual(row.bankIds, ["two"]);
  assert.equal(state.questions.length, 1);
  assert.equal(state.explanations[0].questionId, row.id);
  assert.throws(() => transferBankQuestions(state, "two", "two", selected, true), /有效题库/);
});

test("brief Word export uses AI reasoning even when a preferred official answer has no reasoning", async () => {
  const { blob } = await makeWord({
    title: "简洁解析测试", questions: [{ ...question, id: "q1", answers: [
      { ...validateAnswer(modelAnswer, question), origin: "ai" }, { origin: "official", answer: "B" }
    ] }], topics: [], explanations: [{ questionId: "q1", explanation: "这一段只属于详细解析。" }],
    template: { ...presets[0], briefExplanation: true, explanation: false }
  });
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  if (process.env.MOOC_TEST_ARTIFACTS) {
    await mkdir(process.env.MOOC_TEST_ARTIFACTS, { recursive: true });
    await writeFile(process.env.MOOC_TEST_ARTIFACTS + "/brief.docx", Buffer.from(await blob.arrayBuffer()));
  }
});

test("MOOC card labels and page scores are removed without stripping problem data", () => {
  const original = "恩格斯认为，全部哲学、特别是近代哲学的重大的基本问题是（）";
  const row = normalizeQuestion({ number: 1, stem: "1\n\n单选（1分）\n\n" + original });
  assert.equal(row.stem, original);
  assert.equal(questionStem({ ...row, stem: "1.\n单项选择题 (1 分)：" + original }), original);
  assert.equal(questionStem({ ...row, stem: "1单选(1分)\u200f" + original + "\u200d\n\n" }), original);
  assert.equal(questionStem({ ...row, stem: "\u200c" + original + "\u200e\n" }), original);
  assert.equal(questionStem({ ...row, stem: "2024\n观察以下变化" }), "2024\n观察以下变化");
  assert.equal(questionStem({ ...row, stem: "有两项，每项1分。\n1. 补充信息" }), "有两项，每项1分。\n1. 补充信息");
});

test("DOCX generation produces a ZIP with Chinese questions, explanations, tables and TOC", async () => {
  const { blob, warnings } = await makeWord({
    title: "概率论", questions: [{ ...question, id: "q1", topicIds: ["ind"], answers: [
      { ...validateAnswer(modelAnswer, question), origin: "ai" }
    ] }],
    topics: [{ id: "ind", name: "独立性", parentId: "", formulas: ["P(A | B) = P(A)"] }],
    explanations: [{ questionId: "q1", explanation: "由独立性定义。", steps: "写出概率乘法关系。", pitfalls: "独立与互斥不可混淆。" }],
    template: { ...presets[0], header: "概率论讲义", footer: "学习材料", grouped: true, toc: true, cover: true, page: true }
  });
  assert.deepEqual(warnings, []);
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString(), "PK");
  assert.ok(bytes.includes("word/document.xml"));
  assert.ok(bytes.includes("word/header1.xml"));
  assert.ok(bytes.includes("word/footer1.xml"));
  if (process.env.MOOC_TEST_ARTIFACTS) {
    await mkdir(process.env.MOOC_TEST_ARTIFACTS, { recursive: true });
    await writeFile(process.env.MOOC_TEST_ARTIFACTS + "/core.docx", bytes);
  }
});

test("MV3 content permissions and read-only capture boundary", async () => {
  const manifest = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url), "utf8"));
  const source = await readFile(new URL("../extension/capture.js", import.meta.url), "utf8");
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.content_scripts.flatMap(item => item.js), ["capture.js"]);
  assert.deepEqual(manifest.content_scripts[0].matches, [
    "https://*.icourse163.org/*", "https://*.chaoxing.com/*", "https://*.xuexitong.com/*"
  ]);
  assert.ok(!manifest.permissions.some(name => ["cookies", "scripting", "webRequest", "tabs"].includes(name)));
  assert.doesNotMatch(source, /\.(?:click|submit|requestSubmit|dispatchEvent|execCommand|fetch)\s*\(|\.(?:value|checked)\s*=(?!=)/);
  assert.doesNotMatch(source, /document\.cookie|XMLHttpRequest|chrome\.storage/);
});
