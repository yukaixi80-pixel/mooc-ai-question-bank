import { analyze, complete, endpoint } from "./lib/ai.js";
import { associateAiTopics, backup, classifiedWorkspace, descendants, explanationRecord, prune, restore, saveQuestions, saveTopic, transferBankQuestions, updateTopicLinks, workspace } from "./lib/db.js";
import { missingImageOrigins, prepareImages } from "./lib/images.js";
import { addAnswer, answerRecord, clean, defaults, filterText, lines, normalizeQuestion, origins, preferred, questionStem, raster, signature, types } from "./lib/model.js";
import { toJson } from "./lib/quizvault-json.js";
import { bar, button, check, chosen, cols, download, field, filename, input, muted, node, area, select, sheet } from "./lib/view.js";
import { contents, makeWord, normalTemplate, presets, topicPath } from "./lib/word.js";

const panel = new URLSearchParams(location.search).has("panel");
const nav = {
  scan: ["智能识题", "打开中国大学 MOOC 或学习通练习页，查看题目和 AI 答案。"],
  banks: ["题库管理", "搜索、编辑和备份本地题库。"],
  topics: ["知识点", "查看 AI 自动归类的题目，也可以手动调整知识点关联。"],
  explain: ["解析中心", "生成详细解析，并查看批次进度。"],
  word: ["Word 导出", "选择题库、知识点和排版模板，生成可编辑的 Word 文档。"],
  settings: ["设置", "配置 DeepSeek 或其他 OpenAI 兼容服务，以及界面主题。"]
};
const $ = id => document.getElementById(id);
const screen = () => {
  const page = location.hash.slice(1).split("/")[0];
  return Object.hasOwn(nav, page) ? page : "scan";
};
const route = () => location.hash.slice(1);
const bankMenu = (data, value, multiple = false) => select(data.banks.map(bank => [bank.id, bank.name]), value, multiple);
const topicMenu = (data, value, multiple = true, placeholder = "无") => select([
  ...(multiple ? [] : [["", placeholder]]), ...data.topics.map(topic => [topic.id, topicPath(data.topics, topic.id)])
], value, multiple);
const questionName = question => clean(questionStem(question).split("\n")[0] || question.title || "图片题", 130);
const questionState = question => question.incomplete || !preferred(question) || preferred(question).uncertain;
const platformNames = { mooc: "中国大学 MOOC", chaoxing: "学习通", other: "其他来源" };
function questionPlatforms(row) {
  const urls = [row.url, ...(row.sources || []).map(source => source.url)].filter(Boolean);
  const platforms = urls.map(url => /^https:\/\/(?:[\w-]+\.)*icourse163\.org(?=[:/]|$)/i.test(url) ? "mooc"
    : /^https:\/\/(?:[\w-]+\.)*(?:chaoxing|xuexitong)\.com(?=[:/]|$)/i.test(url) ? "chaoxing" : "other");
  return new Set(platforms.length ? platforms : ["other"]);
}
const storeSettings = async () => ({ ...defaults, ...(await chrome.storage.local.get("settings")).settings });
let statusTimer;
const status = (message = "", error = false) => {
  clearTimeout(statusTimer);
  $("status").textContent = message;
  $("status").hidden = !message;
  $("status").dataset.error = String(error);
  if (message && !error && !message.endsWith("…")) statusTimer = setTimeout(() => status(), 6500);
};
const fail = error => status(error?.message || String(error), true);
const act = fn => async event => {
  const control = event?.currentTarget;
  const old = control?.disabled;
  if (control) {
    control.disabled = true;
    control.setAttribute("aria-busy", "true");
  }
  status();
  try { await fn(event); } catch (error) { fail(error); }
  finally {
    if (control) {
      control.disabled = old;
      control.removeAttribute("aria-busy");
    }
  }
};
const primary = (name, fn) => button(name, act(fn), "");
const secondary = (name, fn) => button(name, act(fn));
const danger = (name, fn) => button(name, act(fn), "secondary danger");
const heading = text => node("h2", {}, text);
const link = (text, hash) => node("a", { href: "#" + hash }, text);
const backLink = fallback => node("a", { href: "#" + fallback, className: "back-link", "data-back": "true" }, "← 返回");
const pill = text => node("span", { className: "pill" }, text);
const fixedText = text => node("p", { className: "question" }, text);
function details(text, ...items) {
  const summary = node("summary", {}, text);
  let offset;
  summary.addEventListener("click", () => { offset = summary.getBoundingClientRect().top; });
  const panel = node("details", {}, summary, items, bar(button("收起", () => {
    panel.open = false;
    summary.focus({ preventScroll: true });
    if (offset === undefined) summary.scrollIntoView({ block: "nearest" });
    else window.scrollBy(0, summary.getBoundingClientRect().top - offset);
  })));
  return panel;
}
const optionalPermission = async origins => !origins.length || chrome.permissions.request({ origins });

const scanSession = tabId => ({
  rows: [], index: 0, tabId, message: "", unreadable: 0, examInProgress: false, edited: new Map(), analyses: new Map(), saved: new Map(),
  running: false
});
let current = scanSession(null);
let saveBankIds;
let newBankDraft = "";
let revision = 0;
let viewVersion = 0;
let bankId = "";
let topicFilter = "";
const bankPages = new Map();
const bankBrowse = new Map();
const routeScroll = new Map();
let bankPageSize = 10;
let pendingQueue = false;
let batchPause = false;
let renderedRoute;
let manualScan = false;

function questionVersion(row) {
  return JSON.stringify([row.type, row.title, row.incomplete, signature(row), row.images.map(image => Boolean(image.data))]);
}

function getAnalysis(session, row) {
  const analysis = session.analyses.get(row.key);
  return analysis?.version === questionVersion(row) ? analysis : undefined;
}

function updateScanAnswer(key) {
  if (screen() !== "scan" || current.rows[current.index]?.key !== key) return;
  const target = $("scan-answer");
  if (target) target.replaceChildren(...scanAnswer(current.rows[current.index]));
}

async function answerScanRow(session, row, settings, explanation = false) {
  const pending = { version: questionVersion(row), phase: "running" };
  if (explanation) pending.explaining = true;
  const previous = getAnalysis(session, row);
  if (explanation) Object.assign(pending, { phase: "idle" }, previous, { explaining: true, explanationError: "" });
  else if (previous?.explanation) pending.explanation = previous.explanation;
  session.analyses.set(row.key, pending);
  if (session === current) updateScanAnswer(row.key);
  const isCurrent = () => session.analyses.get(row.key) === pending &&
    session.rows.some(item => item.key === row.key && questionVersion(item) === pending.version);
  try {
    const prepared = settings.vision ? await prepareImages(row) : row;
    const result = await analyze(settings, prepared, explanation);
    if (!isCurrent()) return;
    if (explanation) {
      pending.explanation = explanationRecord(result);
      pending.explaining = false;
    } else {
      pending.phase = "done";
      pending.answer = answerRecord(result);
    }
    if (session.saving) await session.saving.catch(() => {});
    if (isCurrent() && session.saved.has(row.key)) {
      await workspace(state => {
        const saved = state.questions.find(item => item.id === session.saved.get(row.key));
        if (!saved || signature(saved) !== signature(row)) return;
        if (explanation) {
          state.explanations = [...state.explanations.filter(item => item.questionId !== saved.id),
            { questionId: saved.id, ...pending.explanation }];
        } else {
          saved.answers = addAnswer(saved, pending.answer).answers;
          associateAiTopics(state, saved);
        }
      });
    }
  } catch (error) {
    if (explanation) {
      pending.explaining = false;
      pending.explanationError = error.message;
    } else {
      pending.phase = "error";
      pending.error = error.message;
    }
  } finally {
    if (session.analyses.get(row.key) === pending && !isCurrent()) session.analyses.delete(row.key);
    if (session === current) updateScanAnswer(row.key);
  }
}

async function autoAnswer(session = current) {
  if (session.running || screen() !== "scan") return;
  session.running = true;
  try {
    const settings = await storeSettings();
    if (!settings.key) return;
    while (session === current && screen() === "scan") {
      const available = session.rows.filter(row => {
        const analysis = getAnalysis(session, row);
        return !analysis || analysis.phase === "idle" && !analysis.explaining;
      });
      const row = available.includes(session.rows[session.index]) ? session.rows[session.index] : available[0];
      if (!row) break;
      await answerScanRow(session, row, settings);
      const error = session.analyses.get(row.key)?.error;
      if (error && /HTTP (?:401|403|429|5\d\d)|API 连接失败|API 请求超时/.test(error)) break;
    }
  } finally {
    session.running = false;
  }
}

function renderScanIfIdle() {
  const focused = document.activeElement;
  if (screen() === "scan" && !focused?.closest("#view")?.matches(":is(input,textarea,select,button,summary)")) render().catch(fail);
}

async function scan(force = false) {
  if (manualScan && !force) return;
  const sequence = ++revision;
  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!panel && tab?.url?.startsWith(chrome.runtime.getURL(""))) {
    const candidates = await chrome.tabs.query({
      currentWindow: true, url: chrome.runtime.getManifest().content_scripts.flatMap(script => script.matches)
    });
    tab = candidates.find(item => item.id === current.tabId) ??
      candidates.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] ?? tab;
  }
  if (!tab || sequence !== revision) return;
  const changedTab = current.tabId !== tab.id;
  if (changedTab) current = scanSession(tab.id);
  const previousRows = current.rows;
  const previousUnreadable = current.unreadable;
  const previousMessage = current.message;
  const previousExamState = current.examInProgress;
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "MOOC_SCAN" }, { frameId: 0 });
    if (sequence !== revision) return;
    if (response.error) throw new Error(response.error);
    current.unreadable = response.unreadable || 0;
    current.examInProgress = response.examInProgress === true;
    const previous = current.rows[current.index]?.key;
    const occurrences = new Map();
    current.rows = response.rows.map(normalizeQuestion).map((row, index) => {
      const marker = row.sourceId || signature(row);
      const occurrence = occurrences.get(marker) ?? 0;
      occurrences.set(marker, occurrence + 1);
      const key = JSON.stringify([row.url, marker, occurrence]);
      const edited = current.edited.get(key);
      return { ...row, number: row.number || String(index + 1), ...edited, key };
    });
    const retained = current.rows.findIndex(row => row.key === previous);
    const priorKeys = new Set(previousRows.map(row => row.key));
    current.index = retained >= 0 ? retained : current.rows.some(row => priorKeys.has(row.key))
      ? Math.min(current.index, current.rows.length - 1) : 0;
    current.message = current.examInProgress ? "考试页面已暂停识题。请在考试结束后打开试卷详情，再使用智能识题。"
      : current.rows.length ? "" : "暂未读到可识别的题目。请打开练习题目或交卷后的试卷详情，再重新扫描。";
  } catch (error) {
    if (sequence !== revision) return;
    current.rows = [];
    current.index = 0;
    current.unreadable = 0;
    current.examInProgress = false;
    current.message = "请在当前标签页打开中国大学 MOOC 或学习通练习。首次安装或升级后，请刷新练习页面。";
  }
  if ((force || changedTab || previousExamState !== current.examInProgress) && screen() === "scan") await render();
  else if (previousMessage !== current.message || previousUnreadable !== current.unreadable || previousRows.length !== current.rows.length || current.rows.some((row, index) =>
    row.key !== previousRows[index].key || questionVersion(row) !== questionVersion(previousRows[index]))) renderScanIfIdle();
  autoAnswer().catch(fail);
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "MOOC_DIRTY" && sender.tab?.id === current.tabId && screen() === "scan") scan().catch(fail);
});
chrome.tabs.onActivated.addListener(async ({ windowId }) => {
  if (screen() === "scan" && (await chrome.windows.getCurrent()).id === windowId) scan().catch(fail);
});
chrome.tabs.onUpdated.addListener((id, change) => {
  if (id === current.tabId && change.status === "complete" && screen() === "scan") scan().catch(fail);
});

function presentQuestion(row) {
  return [
    bar(pill(types[row.type]), row.incomplete ? pill("识别待核对") : null, row.images.length ? pill("含图片") : null,
      row.formulas.length ? pill("含公式") : null),
    row.title ? node("h3", {}, row.title) : null,
    fixedText(questionStem(row)),
    row.options.map(option => node("div", { className: "option" }, node("b", {}, option.key), fixedText(option.text))),
    questionMaterial(row),
    row.url ? node("p", {}, node("a", { href: row.url, target: "_blank", rel: "noopener noreferrer" }, row.course || "题目来源")) : null
  ];
}

function questionMaterial(row) {
  return [
    row.tables.map(table => node("div", { className: "table-wrap" }, node("table", {}, node("tbody", {},
      table.map(row => node("tr", {}, row.map(cell => node("td", {}, cell)))))))),
    row.images.map(image => image.data ? node("figure", {},
      image.option ? node("figcaption", {}, "选项 " + image.option) : null,
      node("img", { className: "figure", src: image.data, alt: image.alt || "题目图片" }))
      : muted([image.option ? "选项 " + image.option : "", "图片待载入", image.alt].filter(Boolean).join(" · "))),
    row.formulas.length ? [node("h3", {}, "公式"), row.formulas.map(fixedText)] : null
  ];
}

function answersView(row, collapseReason = false) {
  return row.answers.length ? row.answers.map(answer => node("div", { className: "section" },
    bar(pill(origins[answer.origin]), answer.uncertain ? pill("待核验") : null,
      answer.confidence != null ? pill("模型置信度 " + Math.round(answer.confidence * 100) + "%") : null),
    node("p", { className: "answer" }, answer.answerContent || answer.answer),
    answer.reasoning ? collapseReason ? details("判断依据", fixedText(answer.reasoning)) : fixedText(answer.reasoning) : null,
    answer.knowledgePoints.length ? muted("AI 知识点 · " + answer.knowledgePoints.join("、")) : null,
    answer.model ? muted([answer.model, answer.generatedAt ? new Date(answer.generatedAt).toLocaleString() : ""].filter(Boolean).join(" · ")) : null
  )) : muted("暂无答案。");
}

function editFields(row, save, label = "编辑题目") {
  const type = select(Object.entries(types), row.type);
  const title = input(row.title, { maxLength: 300 });
  const stem = area(row.stem, 5);
  const options = area(row.options.map(option => option.text).join("\n"), 4);
  const formulas = area(row.formulas.join("\n"));
  const images = input("", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp", multiple: true });
  const removeImages = check("替换现有图片");
  const review = check("识别待核对", row.incomplete);
  return details(label,
    cols(field("类型", type), field("标题", title)), field("题干", stem),
    field("选项（每行一项）", options), field("公式（每行一项）", formulas),
    field("添加图片", images), bar(removeImages.label, review.label),
    primary("保存题目修改", async () => {
      if (images.files.length > 8) throw new Error("一道题最多可保存八张图片");
      const nextImages = removeImages.control.checked ? [] : [...row.images];
      for (const file of images.files) {
        if (file.size > 2_000_000) throw new Error("每张图最大 2 MB");
        const data = raster("data:" + file.type + ";base64," + await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        }));
        if (!data) throw new Error("请选择 PNG、JPEG、GIF 或 WebP 图片");
        nextImages.push({ data, alt: file.name });
      }
      if (nextImages.length > 8) throw new Error("一道题最多可保存八张图片");
      if (!clean(stem.value) && !nextImages.length) throw new Error("请补充题干或图片");
      const oldOptions = row.options.map(item => item.text).join("\n");
      const nextOptions = options.value.split(/\r?\n/).map(item => clean(item, 6000));
      while (nextOptions.length && !nextOptions.at(-1)) nextOptions.pop();
      const changesContent = stem.value !== row.stem || options.value !== oldOptions || type.value !== row.type ||
        formulas.value !== row.formulas.join("\n") || removeImages.control.checked || images.files.length;
      await save(normalizeQuestion({
        ...row, type: type.value, title: title.value, stem: stem.value, options: nextOptions,
        formulas: lines(formulas.value), images: nextImages, incomplete: review.control.checked,
        answers: changesContent ? row.answers.map(answer => ({ ...answer, uncertain: true })) : row.answers
      }));
    }));
}

function editAnswer(row, save) {
  const source = select(Object.entries(origins).filter(([key]) => key !== "ai"), "user");
  const value = area(preferred(row)?.answer ?? "");
  const content = area(preferred(row)?.answerContent ?? "");
  return details("记录或修订答案", field("答案来源", source), field("答案", value), field("答案全文", content),
    primary("保存答案", async () => {
      const answer = answerRecord({ origin: source.value, answer: value.value, answerContent: content.value });
      if (!answer) throw new Error("请填写答案");
      await save(addAnswer(row, answer));
    }));
}

function scanAnswer(row) {
  const session = current;
  const analysis = getAnalysis(session, row);
  const display = analysis?.answer ? addAnswer(row, analysis.answer) : row;
  return [
    ...[answersView(display, true)].flat(),
    analysis?.phase === "running" ? node("p", { className: "ai-progress", role: "status" },
      node("span", { className: "pulse", "aria-hidden": "true" }), "正在生成 AI 答案") : null,
    analysis?.error ? node("p", { className: "inline-error", role: "status" }, analysis.error) : null,
    bar(
      analysis?.phase === "running" || analysis?.explaining ? null : secondary(analysis?.answer ? "重新分析" : "尝试分析", async () => {
        await optionalPermission(missingImageOrigins([row]));
        const settings = await storeSettings();
        if (!settings.key) throw new Error("请先在设置中填写 API Key");
        await answerScanRow(session, row, settings);
        autoAnswer(session).catch(fail);
      }),
      preferred(display) ? secondary("复制答案", async () => {
        const answer = preferred(display);
        await navigator.clipboard.writeText(answer.answerContent || answer.answer);
        status("已复制答案。");
      }) : null,
      analysis?.phase === "running" || analysis?.explaining ? null : secondary(
        analysis?.explanation ? "重新生成详细解析" : "生成详细解析", async () => {
          await optionalPermission(missingImageOrigins([row]));
          const settings = await storeSettings();
          if (!settings.key) throw new Error("请先在设置中填写 API Key");
          await answerScanRow(session, row, settings, true);
          autoAnswer(session).catch(fail);
        })
    ),
    analysis?.explaining ? node("p", { className: "ai-progress", role: "status" }, "正在生成详细解析…") : null,
    analysis?.explanationError ? node("p", { className: "inline-error" }, analysis.explanationError) : null,
    analysis?.explanation ? Object.assign(details("详细解析",
      fixedText(analysis.explanation.explanation), fixedText(analysis.explanation.steps),
      fixedText(analysis.explanation.pitfalls), analysis.explanation.formulas.map(fixedText)), { open: true }) : null
  ].flat().filter(Boolean);
}

function scanView(data, settings) {
  if (current.examInProgress) return [sheet(muted(current.message))];
  const total = current.rows.length;
  const row = current.rows[current.index];
  const unreadableNotice = current.unreadable ? muted("已跳过 " + current.unreadable + " 道使用专用字体的学习通题目，可手动录入。") : null;
  const manualEntry = () => editFields(normalizeQuestion({ capturedAt: new Date().toISOString() }), async next => {
    current.index = current.rows.length;
    current.rows.push({ ...next, key: "manual-" + crypto.randomUUID() });
    await render();
    autoAnswer().catch(fail);
  }, "手动录入题目");
  const rescan = secondary("重新扫描", async () => {
    manualScan = true;
    status("正在扫描练习页…");
    try {
      await scan(true);
      if (screen() === "scan") status(current.rows.length ? "已扫描 " + current.rows.length + " 道题。" : current.message);
    } finally { manualScan = false; }
  });
  const edit = async next => {
    if (questionVersion(next) !== questionVersion(row)) current.analyses.delete(row.key);
    const at = current.rows.findIndex(item => item.key === row.key);
    current.edited.set(row.key, next);
    if (at >= 0) current.rows[at] = { ...next, key: row.key };
    await render();
    autoAnswer().catch(fail);
  };
  if (!row) {
    return [
      sheet(muted(current.message || "打开练习页后，使用工具栏按钮打开侧栏。"), unreadableNotice, bar(rescan)),
      sheet(manualEntry())
    ];
  }
  const goto = (index) => { current.index = index; render().then(() => autoAnswer()).catch(fail); };
  const previous = button("上一题", () => goto(current.index - 1));
  const next = button("下一题", () => goto(current.index + 1));
  previous.disabled = current.index === 0;
  next.disabled = current.index >= total - 1;
  return [
    node("section", { className: "sheet scan-toolbar" },
      bar(previous, pill((current.index + 1) + " / " + total), next, rescan),
      unreadableNotice,
      heading("题目"), presentQuestion(row), editFields(row, edit),
      current.unreadable ? manualEntry() : null,
      targetBanks(data, row)),
    node("section", { className: "sheet answer-sheet" }, heading("答案与解析"),
      !settings.key ? muted("填写 API Key 后，识题会自动生成答案。") : null,
      !settings.key ? link("配置 DeepSeek", "settings") : null,
      node("div", { id: "scan-answer", "data-key": row.key }, scanAnswer(row)),
      editAnswer(row, edit))
  ];
}

function targetBanks(data, row) {
  const session = current;
  saveBankIds ??= new Set(data.banks.slice(0, 1).map(bank => bank.id));
  const create = input(newBankDraft, { placeholder: "输入新题库名称", maxLength: 160,
    oninput: event => { newBankDraft = event.currentTarget.value; } });
  const receipt = node("p", { className: "save-receipt", role: "status" });
  const destination = node("small", { className: "muted" });
  const updateDestination = () => {
    const names = data.banks.filter(bank => saveBankIds.has(bank.id)).map(bank => bank.name);
    destination.textContent = names.length ? "保存到 " + names.join("、") : "请选择或新建题库";
  };
  updateDestination();
  const choices = data.banks.map(bank => {
    const option = check(bank.name, saveBankIds.has(bank.id));
    option.control.addEventListener("change", () => {
      if (option.control.checked) saveBankIds.add(bank.id);
      else saveBankIds.delete(bank.id);
      updateDestination();
    });
    return option.label;
  });
  const persist = async keys => {
    if (session.saving) return;
    const rows = session.rows.filter(item => keys.has(item.key));
    if (!rows.some(row => row.stem || row.images.length)) throw new Error("请先录入题目");
    const requested = [...saveBankIds];
    const name = clean(create.value, 160);
    let saved, ids, createdId;
    try {
      session.saving = workspace(state => {
        ids = requested.filter(id => state.banks.some(bank => bank.id === id));
        if (name) {
          createdId = state.banks.find(bank => bank.name === name)?.id ?? crypto.randomUUID();
          if (!state.banks.some(bank => bank.id === createdId)) state.banks.push({ id: createdId, name, category: "", description: "" });
          if (!ids.includes(createdId)) ids.push(createdId);
        }
        saved = saveQuestions(state, rows.map(item => {
          const analysis = getAnalysis(session, item);
          return analysis?.answer ? addAnswer(item, analysis.answer) : item;
        }), ids);
        for (const item of saved) {
          const explanation = getAnalysis(session, rows.find(row => row.key === item.key))?.explanation;
          if (explanation) {
            state.explanations = [...state.explanations.filter(value => value.questionId !== item.id),
              { questionId: item.id, ...explanation }];
          }
        }
      });
      await session.saving;
      for (const item of saved) session.saved.set(item.key, item.id);
    } catch (error) {
      receipt.textContent = error.message;
      receipt.dataset.error = "true";
      return;
    } finally {
      session.saving = null;
    }
    newBankDraft = "";
    saveBankIds = new Set(ids);
    bankId = createdId || ids[0];
    topicFilter = "";
    if (session === current && screen() === "scan" && name) await render();
    const result = $("save-receipt") || receipt;
    result.dataset.error = "false";
    result.replaceChildren("已保存 " + saved.length + " 道题 · ", link("打开题库", "banks"));
  };
  receipt.id = "save-receipt";
  if (session.saved.has(row.key)) receipt.append("此题已保存 · ", link("打开题目", "banks/" + session.saved.get(row.key)));
  const one = () => persist(new Set([row.key]));
  return [
    bar(primary(session.saved.has(row.key) ? "再次保存此题" : "保存此题", one),
      session.rows.length > 1 ? secondary("保存全部", () => persist(new Set(session.rows.map(item => item.key)))) : null, destination),
    details("选择或新建题库", node("div", { className: "bank-choices" }, choices), field("新建题库", create)),
    receipt
  ];
}

function bankEditor(bank, title) {
  const name = input(bank?.name, { maxLength: 160 });
  const category = input(bank?.category, { maxLength: 100 });
  const description = area(bank?.description);
  return details(title, cols(field("题库名称", name), field("分类", category)), field("描述", description),
    primary("保存题库", async () => {
      if (!clean(name.value)) throw new Error("请输入题库名称");
      const id = bank?.id ?? crypto.randomUUID();
      await workspace(state => {
        if (bank && !state.banks.some(item => item.id === id)) throw new Error("题库已删除");
        const value = { id, name: clean(name.value, 160), category: clean(category.value, 100), description: clean(description.value, 1600) };
        state.banks = bank ? state.banks.map(item => item.id === id ? value : item) : [...state.banks, value];
      });
      bankId = id;
      await render();
      status("题库已保存。");
    }));
}

function importExport(data, bank) {
  const file = input("", { type: "file", accept: ".json,application/json" });
  const method = select([["merge", "导入为题库副本"], ["restore", "覆盖恢复所有题库"]], "merge");
  const json = (value, name) => download(toJson(value), filename(name) + ".json", "application/json;charset=utf-8");
  return details("导入、导出与备份",
    bar(bank ? secondary("导出当前题库 JSON", () => json(backup(data, bank.id), bank.name)) : null,
      secondary("备份全部数据", () => json(backup(data), chrome.runtime.getManifest().name + "-备份"))),
    field("选择 JSON 文件", file), field("导入方式", method),
    primary("导入 JSON", async () => {
      const upload = file.files[0];
      if (!upload || upload.size > 100_000_000) throw new Error("请选择不超过 100 MB 的 JSON 文件");
      let raw;
      try { raw = JSON.parse(await upload.text()); } catch { throw new Error("文件无法解析为 JSON"); }
      const imported = restore(raw);
      if (method.value === "restore") {
        if (!confirm("覆盖恢复会替换所有本地题库、知识点、解析和自定义模板。继续？")) return;
        await workspace(() => imported);
      } else {
        await workspace(state => {
          const bankMap = new Map();
          for (const bank of imported.banks) {
            const id = crypto.randomUUID();
            bankMap.set(bank.id, id);
            state.banks.push({ ...bank, id });
          }
          const topics = new Map();
          for (const topic of imported.topics) {
            const parentId = topics.get(topic.parentId) || "";
            let id = state.topics.find(item => item.name === topic.name && item.parentId === parentId)?.id;
            if (!id) {
              id = crypto.randomUUID();
              saveTopic(state, { ...topic, id, parentId });
            }
            topics.set(topic.id, id);
          }
          const signatures = new Map(imported.questions.map(item => [item.id, signature(item)]));
          const prior = new Map(state.questions.map(row => [signature(row), row.id]));
          for (const row of imported.questions) {
            const ids = row.bankIds.map(id => bankMap.get(id));
            const value = { ...row, topicIds: row.topicIds.map(id => topics.get(id)) };
            saveQuestions(state, [value, ...row.sources.map(source => ({ ...value, ...source }))], ids);
          }
          const updated = new Map(state.questions.map(row => [signature(row), row.id]));
          for (const explanation of imported.explanations) {
            const sig = signatures.get(explanation.questionId);
            const id = updated.get(sig);
            if (id && (!prior.has(sig) || !state.explanations.some(item => item.questionId === id))) {
              state.explanations.push({ ...explanation, questionId: id });
            }
          }
          state.templates.push(...imported.templates.map(item => ({ ...item, id: crypto.randomUUID() })));
        });
      }
      bankId = "";
      topicFilter = "";
      await render();
      status("导入完成。");
    }));
}

function bankView(data) {
  const bank = data.banks.find(item => item.id === bankId) || data.banks[0];
  bankId = bank?.id ?? "";
  const banks = bankMenu(data, bankId);
  const bankSearch = input("", { type: "search", placeholder: "按名称、分类或描述搜索" });
  banks.addEventListener("change", () => { bankId = banks.value; topicFilter = ""; render().catch(fail); });
  bankSearch.addEventListener("input", () => {
    banks.replaceChildren(...data.banks.filter(item => filterText(
      [item.name, item.category, item.description].join(" "), bankSearch.value
    )).map(item => node("option", { value: item.id, selected: item.id === bankId }, item.name)));
    if (!banks.querySelector("option:checked") || banks.value !== bankId) banks.selectedIndex = -1;
  });
  const tools = sheet(field("当前题库", banks),
    bank ? bar(primary("导出当前题库为 Word", async () => {
      await exportWord(data, bank, data.questions.filter(item => item.bankIds.includes(bank.id)), presets[0]);
    }), link("自定义 Word 导出", "word/" + bank.id)) : null);
  if (!bank) {
    tools.append(bankEditor(null, "新建题库"), importExport(data, bank));
    return tools;
  }
  const targets = select([["", "选择合并目标"], ...data.banks.filter(item => item.id !== bank.id)
    .map(item => [item.id, item.name])], "");
  if (!bankBrowse.has(bank.id)) bankBrowse.set(bank.id, { query: "", topic: topicFilter, selected: new Set() });
  const browse = bankBrowse.get(bank.id);
  const bankQuestionIds = new Set(data.questions.filter(row => row.bankIds.includes(bank.id)).map(row => row.id));
  for (const id of browse.selected) if (!bankQuestionIds.has(id)) browse.selected.delete(id);
  const scope = topicMenu(data, browse.topic, false, "全部知识点");
  const query = input(browse.query, { type: "search", placeholder: "搜索题干、答案、来源或选项" });
  const typeFilter = select([["", "全部题型"], ...Object.entries(types)], browse.type || "");
  const sourceFilter = select([["", "全部来源"], ...Object.entries(platformNames)], browse.source || "");
  const stateFilter = select([["", "全部状态"], ["review", "待核验"], ["answer", "缺答案"], ["explanation", "缺详细解析"]], browse.state || "");
  typeFilter.setAttribute("aria-label", "题型");
  sourceFilter.setAttribute("aria-label", "来源");
  stateFilter.setAttribute("aria-label", "状态");
  const explained = new Set(data.explanations.filter(item => item.explanation || item.steps).map(item => item.questionId));
  const list = node("div");
  const count = muted("");
  const selection = browse.selected;
  let shown = [];
  let page = bankPages.get(bank.id) ?? 1;
  let pages = 1;
  const pageSize = select([["5", "每页 5 题"], ["10", "每页 10 题"], ["20", "每页 20 题"]], String(bankPageSize));
  pageSize.setAttribute("aria-label", "每页题数");
  pageSize.addEventListener("change", () => {
    bankPageSize = Number(pageSize.value);
    page = 1;
    renderPage();
  });
  const move = delta => {
    page = Math.min(pages, Math.max(1, page + delta));
    renderPage();
    count.scrollIntoView({ block: "nearest" });
  };
  const previous = button("上一页", () => move(-1));
  const next = button("下一页", () => move(1));
  const pageLabel = node("span", { className: "page-label", role: "status" });
  const footerPager = node("div", { className: "bar bank-pagination", role: "group", "aria-label": "题库分页" },
    previous, pageLabel, next);
  const actions = bar();
  const selectShown = secondary("选中筛选结果", () => { for (const row of shown) selection.add(row.id); filter(); });
  const selectPage = secondary("选中本页", () => {
    const start = (page - 1) * bankPageSize;
    for (const row of shown.slice(start, start + bankPageSize)) selection.add(row.id);
    renderPage();
  });
  const updateSelection = () => {
    const hiddenSelected = selection.size - shown.filter(row => selection.has(row.id)).length;
    count.textContent = shown.length + " 道题 · 已选择 " + selection.size + " 道" +
      (hiddenSelected ? "（其中 " + hiddenSelected + " 道在筛选范围外）" : "");
    actions.hidden = !selection.size;
    selectPage.hidden = !shown.length;
    selectShown.hidden = shown.length <= bankPageSize;
  };
  function filter(reset = false) {
    if (reset) page = 1;
    topicFilter = scope.value;
    browse.topic = topicFilter;
    browse.query = query.value;
    browse.type = typeFilter.value;
    browse.source = sourceFilter.value;
    browse.state = stateFilter.value;
    const ids = descendants(data.topics, [topicFilter]);
    shown = data.questions.filter(row => row.bankIds.includes(bank.id) &&
      (!topicFilter || row.topicIds.some(id => ids.has(id))) &&
      (!browse.type || row.type === browse.type) &&
      (!browse.source || questionPlatforms(row).has(browse.source)) &&
      (browse.state === "review" ? questionState(row) :
        browse.state === "answer" ? !preferred(row) : browse.state !== "explanation" || !explained.has(row.id)) &&
      filterText([row.title, questionStem(row), row.course, ...row.options.map(item => item.text),
        ...row.answers.map(item => item.answer + " " + item.answerContent)].join(" "), query.value));
    renderPage();
  }
  function renderPage() {
    pages = Math.max(1, Math.ceil(shown.length / bankPageSize));
    page = Math.min(pages, page);
    bankPages.set(bank.id, page);
    const start = (page - 1) * bankPageSize;
    previous.disabled = page === 1;
    next.disabled = page >= pages;
    pageLabel.textContent = "第 " + page + " / " + pages + " 页";
    footerPager.hidden = pages === 1;
    updateSelection();
    list.replaceChildren(...shown.slice(start, start + bankPageSize).map((row, index) => node("article", { className: "bank-question" },
      bar(input("", { type: "checkbox", checked: selection.has(row.id), "aria-label": "选择 " + questionName(row), onchange: event => {
        if (event.currentTarget.checked) selection.add(row.id);
        else selection.delete(row.id);
        updateSelection();
      } }), node("strong", {}, "题目 " + (start + index + 1)), pill(types[row.type]),
        [...questionPlatforms(row)].filter(key => key !== "other").map(key => pill(platformNames[key])),
        questionState(row) ? pill("待核验") : null),
      fixedText(questionStem(row) || row.title || "图片题"),
      row.options.map(option => node("p", { className: "bank-option" }, node("b", {}, option.key + ". "), option.text)),
      node("div", { className: "bank-answer" },
        node("p", {}, node("strong", {}, "答案"), " " + answerPreview(row)),
        node("a", { href: "#banks/" + row.id, "aria-label": "查看详情 · " + questionName(row) }, "查看详情")))));
    if (!shown.length) list.append(muted(bankQuestionIds.size ? "没有符合筛选条件的题目。" : "此题库还没有题目。"));
  }
  for (const filterControl of [scope, typeFilter, sourceFilter, stateFilter]) {
    filterControl.addEventListener("change", () => filter(true));
  }
  query.addEventListener("input", () => filter(true));
  filter();
  const filters = details("筛选题目", cols(field("题型", typeFilter), field("来源", sourceFilter),
    field("状态", stateFilter), data.topics.length ? field("知识点筛选", scope) : null),
    button("清除筛选", () => {
      for (const control of [scope, typeFilter, sourceFilter, stateFilter, query]) control.value = "";
      filter(true);
    }));
  filters.open = !!(browse.type || browse.source || browse.state || browse.topic || browse.filtersOpen);
  filters.addEventListener("toggle", () => { if (filters.isConnected) browse.filtersOpen = filters.open; });
  tools.append(details("题库管理与备份", field("搜索题库", bankSearch),
      bank.category ? muted(bank.category) : null, bank.description ? fixedText(bank.description) : null,
      bankEditor(null, "新建题库"), importExport(data, bank),
      bankEditor(bank, "修改题库"), details("合并或删除题库",
        field("合并目标题库", targets), bar(
          primary("合并到目标题库", async () => {
            const target = targets.value;
            if (!target) throw new Error("请选择合并目标");
            if (!confirm("将当前题库合并到所选题库，并移除当前题库？")) return;
            await workspace(state => {
              if (!state.banks.some(item => item.id === target)) throw new Error("目标题库已删除");
              for (const row of state.questions) if (row.bankIds.includes(bank.id)) {
                row.bankIds = [...new Set([...row.bankIds.filter(id => id !== bank.id), target])];
              }
              state.banks = state.banks.filter(item => item.id !== bank.id);
            });
            bankId = target;
            await render();
            status("合并完成。");
          }),
          danger("删除当前题库", async () => {
            if (!confirm("删除当前题库？只属于此题库的题目及其解析也会删除。")) return;
            await workspace(state => {
              state.banks = state.banks.filter(item => item.id !== bank.id);
              for (const row of state.questions) row.bankIds = row.bankIds.filter(id => id !== bank.id);
              prune(state);
            });
            await render();
            status("题库已删除。");
          })
        ))));
  const transfer = async move => {
    let count;
    await workspace(state => { count = transferBankQuestions(state, bank.id, targetsForSelection.value, selection, move); });
    if (move) { selection.clear(); await render(); }
    status(count ? (move ? "已移至另一题库：" : "已加入另一题库：") + count + " 道题。" : "目标题库已包含所选题目。");
  };
  const targetsForSelection = select([["", "请选择题库"], ...data.banks.filter(item => item.id !== bank.id)
    .map(item => [item.id, item.name])], "");
  targetsForSelection.setAttribute("aria-label", "批量操作的目标题库");
  const organize = data.banks.length > 1 ? details("整理所选题目", field("批量操作的目标题库", targetsForSelection),
    bar(primary("加入目标题库", () => transfer(false)), secondary("移至目标题库", () => transfer(true)))) : null;
  actions.append(secondary("取消选择", () => { selection.clear(); filter(); }),
        secondary("导出所选题目为 Word", async () => {
          await exportWord(data, bank, data.questions.filter(row => selection.has(row.id)), presets[0]);
        }),
        danger("批量移出题库", async () => {
          if (!selection.size) throw new Error("请先选择题目");
          if (!confirm("移出所选题目？没有其他所属题库的题目及其解析也会删除。")) return;
          await workspace(state => {
            for (const row of state.questions) if (selection.has(row.id)) row.bankIds = row.bankIds.filter(id => id !== bank.id);
            prune(state);
          });
          selection.clear();
          await render();
          status("所选题目已移出题库。");
        }), ...(organize ? [organize] : []));
  return [
    tools,
    sheet(heading("题目"), field("搜索题目", query), filters,
      bar(selectPage, selectShown, pageSize), actions, count, list, footerPager)
  ];
}

function answerPreview(row) {
  const value = preferred(row)?.answer?.trim();
  return value ? (value.length > 180 ? value.slice(0, 179) + "…" : value) : "暂无答案";
}

function detailView(data, id) {
  const row = data.questions.find(question => question.id === id);
  if (!row) return sheet(backLink("banks"), muted("这道题目已经不存在。"));
  const back = node("div", { className: "detail-back bar" }, backLink("banks"));
  const save = async (next, invalidateExplanation = false) => {
    await workspace(state => {
      const saved = state.questions.find(question => question.id === id);
      if (!saved) throw new Error("题目已删除");
      if (state.questions.some(question => question.id !== id && signature(question) === signature(next))) {
        throw new Error("已有内容相同的题目，请在题库中编辑原记录");
      }
      Object.assign(saved, { ...next, id, bankIds: saved.bankIds, sources: saved.sources });
      if (invalidateExplanation) {
        const explanation = state.explanations.find(item => item.questionId === id);
        if (explanation) explanation.uncertain = true;
      }
    });
    await render();
    status("已保存。");
  };
  const selections = topicMenu(data, row.topicIds);
  return [back,
    sheet(bar(row.bankIds.map(id => pill(data.banks.find(item => item.id === id)?.name || ""))), presentQuestion(row),
      editFields(row, next => save(next, signature(row) !== signature(next) || row.type !== next.type)),
      row.sources?.length ? details("来源记录", row.sources.map(item => item.url
        ? node("p", {}, node("a", { href: item.url, target: "_blank", rel: "noopener noreferrer" },
          [item.course, item.number ? "第 " + item.number + " 题" : "", item.capturedAt].filter(Boolean).join(" · ") || "原页面"))
        : muted(item.course))) : null),
    sheet(heading("答案"), answersView(row), editAnswer(row, save),
      bar(primary("重新分析答案", async () => {
        await optionalPermission(missingImageOrigins([row]));
        status("正在分析…");
        const prepared = await prepareImages(row);
        const result = await analyze(await storeSettings(), prepared);
        await workspace(state => {
          const stored = state.questions.find(item => item.id === id);
          if (!stored || signature(stored) !== signature(row) || stored.type !== row.type) throw new Error("题目分析期间已修改，请重新分析");
          Object.assign(stored, addAnswer({ ...stored, type: result.questionType, images: prepared.images }, answerRecord(result)));
          associateAiTopics(state, stored);
        });
        await render();
        status("AI 答案已保存。");
      }))),
    sheet(heading("知识点关联"), field("已关联知识点（可多选）", selections),
      primary("保存关联", async () => {
        await workspace(state => {
          const stored = state.questions.find(item => item.id === id);
          if (!stored) throw new Error("题目已删除");
          updateTopicLinks(stored, state.topics, chosen(selections).filter(topicId => state.topics.some(topic => topic.id === topicId)));
        });
        await render();
        status("知识点关联已更新。");
      })),
    sheet(heading("详细解析"), explanationEditor(data, row))
  ];
}

function topicEditor(data, topic) {
  const name = input(topic?.name, { maxLength: 160 });
  const parent = topicMenu({ topics: data.topics.filter(item => item.id !== topic?.id) }, topic?.parentId || "", false, "一级知识点");
  const description = area(topic?.description);
  const formulas = area(topic?.formulas.join("\n"));
  const tags = input(topic?.tags.join("、"));
  return details(topic ? "编辑知识点" : "新建知识点", cols(field("名称", name), field("父知识点", parent)),
    field("说明", description), field("公式（每行一项）", formulas), field("标签（用顿号分隔）", tags),
    bar(primary("保存知识点", async () => {
      await workspace(state => saveTopic(state, { id: topic?.id ?? crypto.randomUUID(), name: name.value, parentId: parent.value,
        description: description.value, formulas: lines(formulas.value), tags: tags.value.split(/[、,，]/) }));
      await render();
      status("知识点已保存。");
    }), topic ? danger("删除知识点及下级", async () => {
      if (!confirm("删除此知识点及其下级？题目会保留，相关关联会被移除。")) return;
      await workspace(state => {
        const ids = descendants(state.topics, [topic.id]);
        for (const row of state.questions) {
          if (row.topicIds.some(id => ids.has(id))) updateTopicLinks(row, state.topics, row.topicIds.filter(id => !ids.has(id)));
        }
        state.topics = state.topics.filter(item => !ids.has(item.id));
      });
      location.hash = "topics";
      await render();
      status("知识点已删除。");
    }) : null));
}

function topicsView(data, id) {
  const selected = data.topics.find(item => item.id === id);
  const explained = new Set(data.explanations.map(item => item.questionId));
  const coverage = data.questions.filter(row => row.topicIds.length).length;
  const index = [...data.topics].sort((a, b) => topicPath(data.topics, a.id).localeCompare(topicPath(data.topics, b.id), "zh-CN"));
  const list = sheet(heading("知识点统计"), muted("已关联 " + coverage + " / " + data.questions.length + " 道题"),
    topicEditor(data), index.map(topic => {
      const ids = descendants(data.topics, [topic.id]);
      const rows = data.questions.filter(row => row.topicIds.some(id => ids.has(id)));
      return node("div", { className: "row" }, link(topicPath(data.topics, topic.id), "topics/" + topic.id),
        muted(rows.length + " 题 · " + rows.filter(row => explained.has(row.id)).length + " 有解析 · " +
          rows.filter(questionState).length + " 待核验"));
    }));
  if (!selected) return list;
  const ids = descendants(data.topics, [selected.id]);
  const rows = data.questions.filter(row => row.topicIds.some(id => ids.has(id)));
  return [node("div", { className: "detail-back bar" }, backLink("topics")),
    sheet(heading(topicPath(data.topics, selected.id)), fixedText(selected.description),
    selected.formulas.map(fixedText), selected.tags.length ? muted(selected.tags.join(" · ")) : null,
    topicEditor(data, selected), heading("关联题目"),
    rows.length ? rows.map(row => node("div", { className: "row" }, link(questionName(row), "banks/" + row.id))) : muted("暂无关联题目。")), list];
}

async function writeExplanation(row, value, jobId = "") {
  await workspace(state => {
    const saved = state.questions.find(item => item.id === row.id);
    if (!saved || signature(saved) !== signature(row) || saved.type !== row.type) {
      throw new Error("题目已修改或删除，请重新生成解析");
    }
    state.explanations = [...state.explanations.filter(item => item.questionId !== row.id),
      { questionId: row.id, ...explanationRecord(value) }];
    const job = state.jobs.find(item => item.id === jobId);
    if (job) { job.status = "done"; job.error = ""; }
  });
}

function explanationEditor(data, row) {
  const saved = data.explanations.find(item => item.questionId === row.id);
  const text = area(saved?.explanation, 7);
  const steps = area(saved?.steps);
  const formulas = area(saved?.formulas.join("\n"));
  const pitfalls = area(saved?.pitfalls);
  const uncertain = check("解析待核验", saved?.uncertain || false);
  return [
    saved ? [fixedText(saved.explanation), saved.steps ? fixedText(saved.steps) : null,
      saved.formulas.map(fixedText), saved.pitfalls ? fixedText("易错点 · " + saved.pitfalls) : null,
      saved.model ? muted(saved.model + " · " + new Date(saved.generatedAt).toLocaleString()) : null,
      saved.uncertain ? pill("待核验") : null] : muted("尚未生成详细解析。"),
    bar(primary(saved ? "重新生成解析" : "生成解析", async () => {
      await optionalPermission(missingImageOrigins([row]));
      status("正在生成解析…");
      const result = await analyze(await storeSettings(), await prepareImages(row), true);
      await writeExplanation(row, result);
      await render();
      status("已保存详细解析。");
    })),
    details("手动编辑解析", field("详细解析", text), field("解题步骤", steps), field("公式（每行一项）", formulas),
      field("易错点", pitfalls), uncertain.label, bar(secondary("保存解析", async () => {
        if (!clean(text.value)) throw new Error("请填写解析");
        await writeExplanation(row, { ...saved, explanation: text.value, steps: steps.value,
          formulas: lines(formulas.value), pitfalls: pitfalls.value, uncertain: uncertain.control.checked });
        await render();
        status("已保存手动解析。");
      })))
  ];
}

async function runQueue(retry = false) {
  if (pendingQueue) return;
  pendingQueue = true;
  batchPause = false;
  try {
    await navigator.locks.request("mooc-explanations", { ifAvailable: true }, async lock => {
      if (!lock) throw new Error("另一个扩展窗口正在运行解析队列");
      await workspace(state => {
        for (const job of state.jobs) if (job.status === "running" || retry && job.status === "failed") {
          job.status = "pending";
          job.error = "";
        }
      });
      const settings = await storeSettings();
      if (!clean(settings.key)) throw new Error("请先在设置中填写 API Key");
      while (!batchPause) {
        let job, row;
        await workspace(state => {
          job = state.jobs.find(item => item.status === "pending");
          if (job) {
            row = state.questions.find(item => item.id === job.questionId);
            job.status = "running";
          }
        });
        if (!job) break;
        if (screen() === "explain") await render();
        try {
          if (!row) throw new Error("题目已删除");
          const result = await analyze(settings, await prepareImages(row), true);
          await writeExplanation(row, result, job.id);
        } catch (error) {
          await workspace(state => {
            const stored = state.jobs.find(item => item.id === job.id);
            if (stored) { stored.status = "failed"; stored.error = clean(error.message, 400); }
          });
        }
      }
      status(batchPause ? "批次已暂停。" : "批次已处理，请查看每道题的状态。");
    });
  } finally {
    pendingQueue = false;
    if (screen() === "explain") await render();
  }
}

function explainView(data) {
  const banks = bankMenu(data, bankId || data.banks[0]?.id);
  const rows = data.questions.filter(row => row.bankIds.includes(banks.value));
  const onlyMissing = check("仅处理还没有解析的题目", true);
  const statuses = { pending: "等待", running: "处理中", failed: "失败", done: "完成" };
  const pause = secondary("暂停", async () => {
    batchPause = true;
    status("正在暂停，当前请求完成后停止。");
  });
  pause.disabled = !pendingQueue;
  const resume = primary("继续", () => runQueue());
  const retry = secondary("重试失败项", () => runQueue(true));
  resume.disabled = pendingQueue || !data.jobs.some(job => ["pending", "running"].includes(job.status));
  retry.disabled = pendingQueue || !data.jobs.some(job => job.status === "failed");
  banks.addEventListener("change", () => { bankId = banks.value; render().catch(fail); });
  const start = primary("加入队列并开始", async () => {
    const candidates = rows.filter(row => !onlyMissing.control.checked ||
      !data.explanations.some(item => item.questionId === row.id));
    if (!candidates.length) throw new Error("当前题库没有符合条件的题目");
    if (!await optionalPermission(missingImageOrigins(candidates))) status("部分图片未授权，相关解析将标记待核验。");
    await workspace(state => {
      for (const row of candidates) {
        if (!state.questions.some(item => item.id === row.id)) continue;
        const previous = state.jobs.find(job => job.questionId === row.id);
        if (previous?.status === "running" || previous?.status === "pending") continue;
        state.jobs = state.jobs.filter(job => job.questionId !== row.id);
        state.jobs.push({ questionId: row.id, id: crypto.randomUUID(), status: "pending", error: "" });
      }
    });
    await runQueue();
  });
  start.disabled = pendingQueue || !rows.length;
  return [
    sheet(heading("批量生成解析"), field("选择题库", banks), onlyMissing.label,
      muted(rows.length + " 道题 · " + rows.filter(row => data.explanations.some(item => item.questionId === row.id)).length + " 道已有解析"),
      bar(start, pause, resume, retry)),
    sheet(heading("队列"), muted("可以在当前扩展窗口切换页面。关闭此窗口后，重新打开解析中心可继续未完成的批次。"),
      data.jobs.length ? data.jobs.map(job => {
        const row = data.questions.find(item => item.id === job.questionId);
        return node("div", { className: "row" }, pill(statuses[job.status]),
          row ? link(questionName(row), "banks/" + row.id) : null, job.error ? muted(job.error) : null);
      }) : muted("暂无任务。"),
      data.jobs.some(job => job.status === "done") ? bar(secondary("清除已完成记录", async () => {
        await workspace(state => { state.jobs = state.jobs.filter(job => job.status !== "done"); });
        await render();
      })) : null)
  ];
}

function settingsView(settings) {
  const base = input(settings.base, { type: "url", maxLength: 300 });
  const key = input(settings.key, { type: "password", autocomplete: "off", spellcheck: false, maxLength: 1000 });
  const model = input(settings.model, { maxLength: 100 });
  const temp = input(settings.temperature, { type: "number", min: 0, max: 2, step: 0.1 });
  const max = input(settings.maxTokens, { type: "number", min: 64, max: 65536, step: 1 });
  const timeout = input(settings.timeout, { type: "number", min: 5, max: 240, step: 1 });
  const vision = check("发送题目图片给支持视觉的模型", settings.vision);
  const theme = select([["auto", "跟随系统"], ["light", "浅色"], ["dark", "深色"]], settings.theme);
  const form = () => {
    if ([temp, max, timeout].some(item => !item.value || !item.checkValidity())) throw new Error("请检查数值设置");
    return { base: clean(base.value), key: clean(key.value), model: clean(model.value),
      temperature: temp.valueAsNumber, maxTokens: max.valueAsNumber, timeout: timeout.valueAsNumber,
      vision: vision.control.checked, theme: theme.value };
  };
  async function authorize(value) {
    const url = endpoint(value);
    if (url.origin !== "https://api.deepseek.com" && !await optionalPermission([url.origin + "/*"])) {
      throw new Error("此请求需要所选 API 域名的访问权限");
    }
  }
  return [
    sheet(heading("API 配置"), field("API Base URL", base), field("API Key", key), field("模型名称", model),
      details("高级 API 设置", cols(field("Temperature（0–2）", temp), field("最大输出 tokens", max), field("超时（秒）", timeout)),
        vision.label), muted("配置后，智能识题会自动向所选 API 请求答案。"),
      bar(primary("保存配置", async () => {
        const value = form();
        await authorize(value);
        await chrome.storage.local.set({ settings: value });
        status("配置已保存。");
      }), secondary("测试连通性", async () => {
        const value = form();
        await authorize(value);
        status("正在测试 API…");
        const result = await complete(value, [
          { role: "system", content: '仅返回 JSON 对象 {"ok":true}' }, { role: "user", content: "连通性测试" }
        ]);
        if (result?.ok !== true) throw new Error("API 已响应，但模型没有返回预期的 JSON");
        status("API 连通性测试通过。");
      }))),
    sheet(heading("系统设置"), field("界面主题", theme), secondary("保存主题", async () => {
      await chrome.storage.local.set({ settings: { ...await storeSettings(), theme: theme.value } });
      document.documentElement.dataset.theme = theme.value;
      status("主题已保存。");
    }))
  ];
}

let templateId = "study";
async function exportWord(data, bank, rows, template, groupIds) {
  if (!rows.length) throw new Error("请先在导出范围内保存或选择题目");
  if (template.images) await optionalPermission(missingImageOrigins(rows));
  status("正在生成 Word 文档…");
  const questions = [];
  for (const row of rows) questions.push(template.images ? await prepareImages(row) : row);
  const { blob, warnings } = await makeWord({
    title: bank.name, questions, topics: data.topics, explanations: data.explanations, template, groupIds
  });
  download(blob, filename(bank.name) + ".docx");
  status(warnings.length ? "Word 已生成。" + warnings.slice(0, 8).join("；") : "Word 已生成。");
}

function wordView(data, initialBank) {
  if (data.banks.some(bank => bank.id === initialBank)) bankId = initialBank;
  const banks = bankMenu(data, bankId || data.banks[0]?.id);
  const topics = topicMenu(data, []);
  const templates = [...presets, ...data.templates];
  const active = templates.find(item => item.id === templateId) || presets[0];
  const t = normalTemplate(active);
  const templatesMenu = select(templates.map(item => [item.id, item.name + (item.mode ? " · " + item.mode : "")]), active.id);
  templatesMenu.addEventListener("change", () => { templateId = templatesMenu.value; render().catch(fail); });
  banks.addEventListener("change", () => {
    bankId = banks.value;
    if (initialBank) history.replaceState(history.state, "", "#word/" + bankId);
  });
  const toggles = Object.entries(contents).map(([key, title]) => [key, check(title, t[key])]);
  const header = input(t.header, { maxLength: 160 });
  const footer = input(t.footer, { maxLength: 160 });
  const cn = input(t.chineseFont, { maxLength: 60 });
  const en = input(t.englishFont, { maxLength: 60 });
  const margin = input(t.margin, { type: "number", min: 5, max: 45 });
  const size = input(t.size, { type: "number", min: 6, max: 40, step: 0.5 });
  const headingSize = input(t.headingSize, { type: "number", min: 8, max: 52, step: 0.5 });
  const line = input(t.line, { type: "number", min: 0.8, max: 4, step: 0.05 });
  const after = input(t.after, { type: "number", min: 0, max: 60, step: 0.5 });
  const page = check("页码", t.page);
  const grouped = check("按知识点分组", t.grouped);
  const numbering = select([["arabic", "1."], ["question", "第 1 题"], ["none", "无编号"]], t.numbering);
  const color = input("#" + t.color, { type: "color" });
  const style = select([["regular", "常规"], ["bold", "粗体"], ["italic", "斜体"]], t.answerStyle);
  const name = input(presets.some(item => item.id === active.id) ? "" : active.name, { maxLength: 120 });
  const get = () => {
    if ([margin, size, headingSize, line, after].some(item => !item.value || !item.checkValidity())) {
      throw new Error("请检查页面排版数值");
    }
    return {
      ...Object.fromEntries(toggles.map(([key, item]) => [key, item.control.checked])),
      header: header.value, footer: footer.value, chineseFont: cn.value, englishFont: en.value,
      margin: margin.valueAsNumber, size: size.valueAsNumber, headingSize: headingSize.valueAsNumber,
      line: line.valueAsNumber, after: after.valueAsNumber, page: page.control.checked, grouped: grouped.control.checked,
      numbering: numbering.value, color: color.value.slice(1), answerStyle: style.value
    };
  };
  return [
    sheet(cols(field("题库", banks), field("模板", templatesMenu)),
      data.topics.length ? details("筛选知识点", field("知识点（留空导出整个题库）", topics), grouped.label) : null,
      bar(primary("生成 Word 文档", async () => {
        const bank = data.banks.find(item => item.id === banks.value);
        if (!bank) throw new Error("请选择题库");
        const selection = chosen(topics);
        const ids = selection.length ? descendants(data.topics, selection) : undefined;
        const rows = data.questions.filter(row => row.bankIds.includes(bank.id) && (!ids || row.topicIds.some(id => ids.has(id))));
        await exportWord(data, bank, rows, { ...get(), mode: active.mode }, ids);
      }), backLink("banks")), details("版式与模板选项", heading("包含内容"),
      node("div", { className: "section" }, toggles.map(([, item]) => item.label)),
      heading("A4 排版"), cols(field("页边距（mm）", margin), field("中文字体", cn), field("英文字体", en),
        field("正文字号（pt）", size), field("标题字号（pt）", headingSize), field("行间距（倍）", line),
        field("段后间距（pt）", after), field("题目编号", numbering), field("答案颜色", color), field("答案样式", style)),
      cols(field("页眉", header), field("页脚", footer)), page.label,
      field("自定义模板名称", name), bar(secondary("保存为自定义模板", async () => {
        const title = clean(name.value, 120);
        if (!title) throw new Error("请输入模板名称");
        const id = crypto.randomUUID();
        const options = normalTemplate(get());
        await workspace(state => {
          const previous = state.templates.find(item => item.name === title);
          if (previous) {
            Object.assign(previous, options, { mode: active.mode || "自定义版" });
            templateId = previous.id;
          } else {
            state.templates.push({ ...options, id, name: title, mode: active.mode === "考试复习版" ? active.mode : "自定义版" });
            templateId = id;
          }
        });
        await render();
        status("模板已保存。");
      }), data.templates.some(item => item.id === active.id) ? danger("删除模板", async () => {
        if (!confirm("删除当前自定义模板？")) return;
        await workspace(state => { state.templates = state.templates.filter(item => item.id !== active.id); });
        templateId = "study";
        await render();
        status("模板已删除。");
      }) : null)))
  ];
}

async function render() {
  const version = ++viewVersion;
  const [data, settings] = await Promise.all([classifiedWorkspace(), storeSettings()]);
  if (version !== viewVersion) return;
  const page = screen();
  const [, id] = route().split("/");
  const currentRoute = route() || page;
  const changed = renderedRoute !== currentRoute;
  if (changed && renderedRoute) routeScroll.set(renderedRoute, window.scrollY);
  const title = page === "banks" && id ? "题目详情" : nav[page][0];
  $("title").textContent = title;
  $("subtitle").textContent = nav[page][1];
  document.documentElement.dataset.theme = settings.theme;
  $("nav").replaceChildren(...Object.entries(nav).filter(([key]) => key !== "word").map(([key, [title]]) =>
    node("a", { href: "#" + key, "aria-current": key === page ? "page" : null }, title)));
  const views = {
    scan: () => scanView(data, settings),
    banks: () => id ? detailView(data, id) : bankView(data), topics: () => topicsView(data, id),
    explain: () => explainView(data), word: () => wordView(data, id), settings: () => settingsView(settings)
  };
  const items = views[page]();
  $("view").replaceChildren(...[items].flat());
  if (changed) {
    renderedRoute = currentRoute;
    window.scrollTo(0, routeScroll.get(currentRoute) ?? 0);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      $("view").animate([{ opacity: 0.55, transform: "translateY(7px)" }, { opacity: 1, transform: "translateY(0)" }],
        { duration: 210, easing: "ease-out" });
    }
  }
}

$("desktop").hidden = !panel;
$("desktop").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("index.html#" + (route() || screen())) });
});
history.scrollRestoration = "manual";
function enterRoute() {
  if (route() === "banks" && history.state?.moocBank) bankId = history.state.moocBank;
  status();
  if (screen() === "scan") scan(true).catch(fail);
  else render().catch(fail);
}
document.addEventListener("click", event => {
  const anchor = event.target.closest?.('a[href^="#"]');
  if (!anchor || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (anchor.dataset.back && history.state?.moocFrom) {
    event.preventDefault();
    history.back();
    return;
  }
  if (anchor.hash === location.hash) return;
  event.preventDefault();
  if (route() === "banks") history.replaceState({ ...history.state, moocBank: bankId }, "");
  history.pushState({ moocFrom: true }, "", anchor.hash);
  enterRoute();
});
window.addEventListener("hashchange", enterRoute);
if (screen() === "scan") scan(true).catch(fail);
else render().catch(fail);
