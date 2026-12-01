import { addAnswer, clean, normalizeQuestion, signature, textList } from "./model.js";

const schema = "mooc-ai-question-bank/v1";
const seed = () => ({
  schema, banks: [{ id: "1", name: "默认题库", category: "", description: "" }],
  questions: [], topics: [], explanations: [], templates: [], jobs: [], aiTopicsLinked: true
});
let database;

function open() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("mooc-ai-question-bank", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("workspace");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

// One transactional record keeps cross-bank writes and backup restores atomic.
export async function workspace(update) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("workspace", update ? "readwrite" : "readonly");
    const store = tx.objectStore("workspace");
    const request = store.get("main");
    let result, failure;
    request.onsuccess = () => {
      const state = request.result ?? seed();
      try {
        result = update ? update(state) ?? state : state;
        if (update) store.put(result, "main");
      } catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error || new Error("数据库操作已取消"));
  });
}

export function saveQuestions(state, rows, bankIds) {
  const target = bankIds.filter(id => state.banks.some(bank => bank.id === id));
  if (!target.length) throw new Error("请选择至少一个题库");
  const bySig = new Map(state.questions.map(row => [signature(row), row]));
  const saved = [];
  for (const value of rows) {
    const row = normalizeQuestion(value);
    if (!row.stem && !row.images.length) continue;
    row.topicIds = row.topicIds.filter(id => state.topics.some(topic => topic.id === id));
    const sig = signature(row);
    const prior = bySig.get(sig);
    if (prior) {
      prior.bankIds = [...new Set([...prior.bankIds, ...target])];
      prior.topicIds = [...new Set([...prior.topicIds, ...row.topicIds])];
      if (value.reviewedSuggestions) {
        prior.reviewedSuggestions = textList([...(prior.reviewedSuggestions ?? []), ...textList(value.reviewedSuggestions, 40)], 40);
      }
      for (const answer of row.answers) prior.answers = addAnswer(prior, answer).answers;
      if (row.answers.some(answer => answer.origin === "ai")) associateAiTopics(state, prior);
      prior.incomplete &&= row.incomplete;
      prior.sources = mergeSources(prior.sources, [sourceOf(row)]);
      saved.push({ key: value.key, id: prior.id });
    } else {
      const record = {
        ...row, id: crypto.randomUUID(), bankIds: target, sources: mergeSources([], [sourceOf(row)]),
        reviewedSuggestions: textList(value.reviewedSuggestions, 40)
      };
      state.questions.push(record);
      associateAiTopics(state, record);
      bySig.set(sig, record);
      saved.push({ key: value.key, id: record.id });
    }
  }
  return saved;
}

const topicName = name => clean(name, 160).normalize("NFKC").replace(/\s+/g, " ").trim();
const topicKey = name => topicName(name).toLowerCase();

export function associateAiTopics(state, row) {
  const ai = row.answers.findLast(answer => answer.origin === "ai");
  if (!ai?.knowledgePoints?.length) return;
  const linked = new Set(row.topicIds);
  const ignored = new Set((row.reviewedSuggestions ?? []).map(topicKey));
  const names = new Map(ai.knowledgePoints.map(name => [topicKey(name), topicName(name)]));
  for (const [key, name] of names) {
    if (!key || ignored.has(key)) continue;
    const matches = state.topics.filter(topic => topicKey(topic.name) === key);
    let topic = matches.find(item => linked.has(item.id)) || matches.find(item => !item.parentId) || matches[0];
    if (!topic) {
      topic = { id: crypto.randomUUID(), parentId: "", name, description: "", tags: [], formulas: [] };
      state.topics.push(topic);
    }
    linked.add(topic.id);
  }
  row.topicIds = [...linked];
}

export async function classifiedWorkspace() {
  const snapshot = await workspace();
  if (snapshot.aiTopicsLinked) return snapshot;
  return workspace(state => {
    if (state.aiTopicsLinked) return;
    for (const row of state.questions) associateAiTopics(state, row);
    state.aiTopicsLinked = true;
  });
}

export function updateTopicLinks(row, topics, nextIds) {
  const next = new Set(nextIds);
  const previous = new Set(row.topicIds);
  const removed = topics.filter(topic => previous.has(topic.id) && !next.has(topic.id)).map(topic => topicKey(topic.name));
  const added = new Set(topics.filter(topic => next.has(topic.id)).map(topic => topicKey(topic.name)));
  row.reviewedSuggestions = [...new Set([...(row.reviewedSuggestions ?? []).filter(name => !added.has(topicKey(name))), ...removed])];
  row.topicIds = [...next];
}

const sourceOf = row => ({
  url: row.url, course: row.course, number: row.number, sourceId: row.sourceId, capturedAt: row.capturedAt
});
function mergeSources(existing = [], added) {
  const byPage = new Map(existing.map(item => [JSON.stringify([item.url, item.number, item.course]), item]));
  for (const item of added) {
    if (item.url || item.course) byPage.set(JSON.stringify([item.url, item.number, item.course]), item);
  }
  return [...byPage.values()];
}

export function prune(state) {
  state.questions = state.questions.filter(row => row.bankIds.length);
  const ids = new Set(state.questions.map(row => row.id));
  state.explanations = state.explanations.filter(row => ids.has(row.questionId));
  state.jobs = state.jobs.filter(row => ids.has(row.questionId));
}

export function transferBankQuestions(state, sourceId, targetId, selected, move) {
  if (!targetId || targetId === sourceId || !state.banks.some(bank => bank.id === targetId)) {
    throw new Error("请选择另一个有效题库");
  }
  let count = 0;
  for (const row of state.questions) {
    if (!selected.has(row.id) || !row.bankIds.includes(sourceId)) continue;
    const bankIds = move ? row.bankIds.filter(id => id !== sourceId) : row.bankIds;
    const next = [...new Set([...bankIds, targetId])];
    if (move || next.length !== row.bankIds.length) count++;
    row.bankIds = next;
  }
  return count;
}

export function saveTopic(state, topic) {
  const name = clean(topic.name, 160);
  if (!name) throw new Error("请填写知识点名称");
  if (topic.parentId && !state.topics.some(item => item.id === topic.parentId)) throw new Error("父知识点已删除");
  const next = {
    ...topic, name, description: clean(topic.description, 1600),
    formulas: textList(topic.formulas, 40), tags: textList(topic.tags, 40)
  };
  const topics = [...state.topics.filter(item => item.id !== topic.id), next];
  if (topics.some(item => item.id !== next.id && item.parentId === next.parentId && item.name === name)) {
    throw new Error("同级已有同名知识点");
  }
  const parents = new Map(topics.map(item => [item.id, item.parentId]));
  for (const item of topics) {
    const seen = new Set([item.id]);
    let parent = item.parentId;
    while (parent) {
      if (seen.has(parent) || seen.size >= 3) throw new Error("知识点最多三级，且不能形成循环");
      seen.add(parent);
      parent = parents.get(parent);
    }
  }
  state.topics = topics;
}

export function descendants(topics, selected) {
  const ids = new Set(selected);
  for (let depth = 0; depth < 3; depth++) {
    for (const topic of topics) if (ids.has(topic.parentId)) ids.add(topic.id);
  }
  return ids;
}

export function explanationRecord(value) {
  return {
    explanation: clean(value.explanation), steps: clean(value.steps), pitfalls: clean(value.pitfalls),
    formulas: textList(value.formulas, 40), model: clean(value.model, 100),
    generatedAt: clean(value.generatedAt, 50), uncertain: !!value.uncertain
  };
}

export function backup(state, bankId = "") {
  const banks = bankId ? state.banks.filter(bank => bank.id === bankId) : state.banks;
  const questions = bankId ? state.questions.filter(row => row.bankIds.includes(bankId))
    .map(row => ({ ...row, bankIds: [bankId] })) : state.questions;
  return {
    ...state, banks, questions,
    explanations: state.explanations.filter(item => questions.some(row => row.id === item.questionId)),
    jobs: []
  };
}

export function restore(value) {
  if (value?.schema !== schema || !["banks", "questions", "topics", "explanations", "templates"].every(key =>
    Array.isArray(value[key]) && value[key].every(item => item && typeof item === "object" && !Array.isArray(item)))) {
    throw new Error("文件不是本扩展的 v1 JSON 备份");
  }
  const idOf = item => {
    if (typeof item.id !== "string" || !/^[a-z\d-]{1,80}$/i.test(item.id)) throw new Error("备份存在无效 ID");
    return item.id;
  };
  const state = { schema, banks: [], questions: [], topics: [], explanations: [], templates: [], jobs: [] };
  const track = rows => {
    const keys = rows.map(idOf);
    if (new Set(keys).size !== keys.length) throw new Error("备份存在重复 ID");
  };
  for (const key of ["banks", "questions", "topics", "templates"]) track(value[key]);
  state.banks = value.banks.map(item => ({
    id: idOf(item), name: clean(item.name, 160) || "未命名题库",
    category: clean(item.category, 100), description: clean(item.description, 1600)
  }));
  let pending = [...value.topics];
  for (let depth = 0; depth < 3 && pending.length; depth++) {
    const ready = pending.filter(item => !item.parentId || state.topics.some(topic => topic.id === item.parentId));
    for (const item of ready) saveTopic(state, {
      id: idOf(item), parentId: clean(item.parentId, 80), name: item.name,
      description: item.description, formulas: item.formulas, tags: item.tags
    });
    pending = pending.filter(item => !ready.includes(item));
  }
  if (pending.length) throw new Error("备份知识点层级或父子关系无效");
  const idMap = new Map();
  const bySignature = new Map();
  for (const item of value.questions) {
    const row = normalizeQuestion(item);
    if (!row.stem && !row.images.length) throw new Error("备份含空题目");
    const bankIds = textList(item.bankIds, 10000).filter(id => state.banks.some(bank => bank.id === id));
    if (!bankIds.length) throw new Error("备份题目缺少所属题库");
    const topicIds = row.topicIds.filter(id => state.topics.some(topic => topic.id === id));
    const sources = mergeSources([], [
      sourceOf(row), ...(Array.isArray(item.sources) ? item.sources.slice(0, 500).map(source =>
        sourceOf(normalizeQuestion(source ?? {}))) : [])
    ]);
    const sig = signature(row);
    const prior = bySignature.get(sig);
    if (prior) {
      prior.bankIds = [...new Set([...prior.bankIds, ...bankIds])];
      prior.topicIds = [...new Set([...prior.topicIds, ...topicIds])];
      prior.reviewedSuggestions = textList([...(prior.reviewedSuggestions ?? []), ...textList(item.reviewedSuggestions, 40)], 40);
      prior.sources = mergeSources(prior.sources, sources);
      for (const answer of row.answers) prior.answers = addAnswer(prior, answer).answers;
      idMap.set(item.id, prior.id);
    } else {
      const record = { ...row, bankIds, topicIds, sources, id: idOf(item),
        reviewedSuggestions: textList(item.reviewedSuggestions, 40) };
      state.questions.push(record);
      bySignature.set(sig, record);
      idMap.set(item.id, record.id);
    }
  }
  const explanations = new Map();
  for (const item of value.explanations) {
    const questionId = idMap.get(item.questionId);
    const record = explanationRecord(item);
    if (questionId && record.explanation) explanations.set(questionId, { questionId, ...record });
  }
  state.explanations = [...explanations.values()];
  state.templates = value.templates.map(item => ({ ...item, id: idOf(item), name: clean(item.name, 120) || "自定义模板" }));
  for (const row of state.questions) associateAiTopics(state, row);
  state.aiTopicsLinked = true;
  return state;
}
