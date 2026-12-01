export const types = {
  unknown: "待确认", single_choice: "单选题", multiple_choice: "多选题",
  true_false: "判断题", fill_blank: "填空题", short_answer: "简答题",
  essay: "论述题", math: "数学题"
};
export const origins = { ai: "AI 生成", user: "用户确认", official: "官方公布", third_party: "第三方题库" };
export const defaults = {
  base: "https://api.deepseek.com", key: "", model: "deepseek-flash", temperature: 0.3,
  maxTokens: 4096, timeout: 90, vision: true, theme: "auto"
};

export const lines = value => String(value ?? "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
export const clean = (value, limit = 30000) => typeof value === "string" ? value.trim().slice(0, limit) : "";
export const label = index => index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
export const textList = (value, limit = 100) => Array.isArray(value)
  ? [...new Set(value.slice(0, limit).map(item => clean(item)).filter(Boolean))] : [];
export const has = (record, key) => typeof key === "string" && Object.hasOwn(record, key);

export function safeUrl(value, retainRoute = false) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    const allowed = /^(?:id|tid|cid|quizId|examId|testId|lessonId|courseId|unitId|paperId|termId|workId|workAnswerId)$/i;
    const publicParams = params => new URLSearchParams(
      [...params].filter(([key, val]) => allowed.test(key) && /^\d{1,24}$/.test(val))
    ).toString();
    const [route, hashQuery] = url.hash.split("?");
    const routeParams = publicParams(new URLSearchParams(hashQuery));
    url.search = retainRoute ? publicParams(url.searchParams) : "";
    url.hash = retainRoute && /^#\/[a-z\d/_-]{1,160}$/i.test(route)
      ? route + (routeParams ? `?${routeParams}` : "") : "";
    return url.href;
  } catch {
    return "";
  }
}

export function raster(value) {
  return typeof value === "string" && value.length <= 2_800_000 &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/]+={0,2}$/i.test(value) ? value : "";
}

export function answerRecord(value) {
  if (!value || !has(origins, value.origin) || !clean(value.answer)) return null;
  return {
    origin: value.origin, answer: clean(value.answer), answerContent: clean(value.answerContent),
    confidence: typeof value.confidence === "number" && value.confidence >= 0 && value.confidence <= 1 ? value.confidence : null,
    reasoning: clean(value.reasoning), knowledgePoints: textList(value.knowledgePoints, 20),
    uncertain: value.origin === "ai" ? value.uncertain !== false : !!value.uncertain,
    model: clean(value.model, 100), generatedAt: clean(value.generatedAt, 50)
  };
}

export function normalizeQuestion(value = {}) {
  const options = Array.isArray(value.options) ? value.options.slice(0, 40).map((item, index) => ({
    key: label(index), text: clean(typeof item === "string" ? item : item?.text, 6000)
  })) : [];
  const bit = item => ({
    data: raster(item?.data), url: safeUrl(item?.url), alt: clean(item?.alt, 500),
    option: options.some(option => option.key === item?.option) ? item.option : ""
  });
  const images = Array.isArray(value.images)
    ? value.images.slice(0, 8).map(bit).filter(item => item.data || item.url || item.alt) : [];
  const tables = Array.isArray(value.tables) ? value.tables.slice(0, 6).filter(Array.isArray).map(table =>
    table.slice(0, 40).filter(Array.isArray).map(row => row.slice(0, 16).map(cell => clean(cell, 1200)))
  ).filter(table => table.some(row => row.length)) : [];
  const row = {
    number: clean(String(value.number ?? ""), 30), type: has(types, value.type) ? value.type : "unknown",
    sourceId: typeof value.sourceId === "string" && /^[a-z\d_-]{1,80}$/i.test(value.sourceId) ? value.sourceId : "",
    title: clean(value.title, 300), stem: clean(value.stem), options, images, tables,
    formulas: textList(value.formulas, 35), course: clean(value.course, 200), url: safeUrl(value.url, true),
    capturedAt: clean(value.capturedAt, 50), incomplete: !!value.incomplete,
    answers: Array.isArray(value.answers) ? value.answers.slice(0, 30).map(answerRecord).filter(Boolean) : [],
    topicIds: textList(value.topicIds)
  };
  row.stem = questionStem(row);
  return row;
}

export function signature(question) {
  const canonical = value => value.normalize("NFKC").replace(/\s+/g, " ").trim();
  const { options, formulas, tables, images } = question;
  return JSON.stringify([
    canonical(questionStem(question)), options.map(option => canonical(option.text)),
    formulas.map(canonical), tables.map(table => table.map(row => row.map(canonical))),
    images.map(item => [item.option, item.url || item.data || item.alt])
  ]);
}

export function questionStem(row) {
  let stem = stripWebMarks(row.stem);
  // Earlier versions appended table cells to the stem as well as saving the table.
  for (const table of [...row.tables].reverse()) {
    const cells = table.flat().join(" ").trim().split(/\s+/).filter(Boolean);
    if (cells.length < 2) continue;
    const escaped = cells.map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    stem = stem.replace(new RegExp("(?:\\n+\\s*)" + escaped.join("\\s+") + "\\s*$", "u"), "").trimEnd();
  }
  const header = /^(?:第[ \t]*)?(\d{1,5})(?:[.．、)）:：题])?[ \t]*$/u;
  const label = /^(?:(?:单(?:项)?选(?:择)?|多(?:项)?选(?:择)?|不定项(?:选择)?|判断|是非|填空|简答|问答|论述|计算|证明|数学)题?)(?:[ \t]*[（(][ \t]*\d+(?:[.．]\d+)?[ \t]*分[ \t]*[）)])?[ \t]*[:：]?[ \t]*$/u;
  const scoredPrefix = /^(?:第[ \t]*\d{1,5}[ \t]*题[ \t]*|\d{1,5}[.．、]?[ \t]*)?(?:单(?:项)?选(?:择)?|多(?:项)?选(?:择)?|不定项(?:选择)?|判断|是非|填空|简答|问答|论述|计算|证明|数学)题?[ \t]*[（(][ \t]*\d+(?:[.．]\d+)?[ \t]*分[ \t]*[）)][ \t]*[:：]?[ \t]*/u;
  const body = stem.trim().split(/\r?\n/).map(line => line.trim());
  const nonempty = body.filter(Boolean);
  const first = nonempty[0]?.match(header);
  if (first && nonempty.length > 1 && (label.test(nonempty[1]) ||
      scoredPrefix.test(nonempty[1]) || first[1] === String(row.number ?? ""))) body.splice(0, body.indexOf(nonempty[0]) + 1);
  while (body.length > 1 && (!body[0] || label.test(body[0]))) body.shift();
  const cleaned = body.join("\n").trim().replace(scoredPrefix, "").trim();
  return cleaned || (row.tables.length ? "见下表。" : "");
}

export function stripWebMarks(value) {
  return String(value ?? "").replace(/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "");
}

export function addAnswer(question, answer) {
  return { ...question, answers: [...question.answers.filter(item => item.origin !== answer.origin), answer] };
}

export function preferred(question) {
  return ["official", "user", "third_party", "ai"].map(origin =>
    question.answers.findLast(answer => answer.origin === origin)
  ).find(Boolean);
}

export function filterText(row, query) {
  return query.toLowerCase().trim().split(/\s+/).every(term => row.toLowerCase().includes(term));
}
