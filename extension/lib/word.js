import {
  AlignmentType, Document, Footer, Header, HeadingLevel, ImageRun, ImportedXmlComponent, PageNumber, Packer, Paragraph,
  Table, TableCell, TableOfContents, TableRow, TextRun, WidthType
} from "../vendor/docx.mjs";
import { clean, origins, preferred, questionStem, raster, stripWebMarks, types } from "./model.js";

const productName = "学习通·MOOC题库";

export const contents = {
  cover: "封面", toc: "目录", question: "题目", options: "全部选项", answer: "答案",
  briefExplanation: "简洁解析", explanation: "详细解析", topics: "知识点", formulas: "公式", pitfalls: "易错点",
  images: "图片", origin: "答案来源"
};
const standard = {
  cover: false, toc: false, question: true, options: true, answer: true, briefExplanation: false, explanation: true,
  topics: false, formulas: true, pitfalls: false, images: true, origin: false,
  margin: 25, chineseFont: "宋体", englishFont: "宋体", size: 12, headingSize: 14,
  line: 1.15, after: 6, header: "", footer: "", page: false,
  numbering: "arabic", color: "16A34A", answerStyle: "bold", grouped: false
};
export const presets = [
  { ...standard, id: "study", name: "分类题库", mode: "参考样式" },
  { ...standard, id: "review", name: "考试复习", mode: "考试复习版", cover: false, toc: false, options: false, pitfalls: false },
  { ...standard, id: "archive", name: "题库归档", mode: "基础版", cover: false, toc: false, explanation: false, topics: false, pitfalls: false },
  { ...standard, id: "print", name: "极简打印", mode: "自定义版", cover: false, toc: false, color: "000000", headingSize: 12, after: 3 }
];

const bounded = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
};
export function normalTemplate(value = {}) {
  return {
    ...Object.fromEntries([...Object.keys(contents), "page", "grouped"].map(key => [
      key, typeof value[key] === "boolean" ? value[key] : standard[key]
    ])),
    margin: bounded(value.margin, 5, 45, standard.margin),
    chineseFont: clean(value.chineseFont, 60) || standard.chineseFont,
    englishFont: clean(value.englishFont, 60) || standard.englishFont,
    size: bounded(value.size, 6, 40, standard.size),
    headingSize: bounded(value.headingSize, 8, 52, standard.headingSize),
    line: bounded(value.line, 0.8, 4, standard.line), after: bounded(value.after, 0, 60, standard.after),
    header: clean(value.header, 160), footer: clean(value.footer, 160),
    numbering: ["arabic", "question", "none"].includes(value.numbering) ? value.numbering : standard.numbering,
    color: typeof value.color === "string" && /^[a-f\d]{6}$/i.test(value.color) ? value.color.toUpperCase() : standard.color,
    answerStyle: ["regular", "bold", "italic"].includes(value.answerStyle) ? value.answerStyle : standard.answerStyle
  };
}

const twip = mm => Math.round(mm * 1440 / 25.4);
const visibleText = (value, options) => [new TextRun({ ...options, text: wordLine(value) })];
const typeOrder = ["single_choice", "multiple_choice", "true_false", "fill_blank", "short_answer", "essay", "math", "unknown"];
const typeLabel = { ...types, single_choice: "单项选择题", multiple_choice: "多项选择题", unknown: "其他题目" };
const sectionNumber = [..."一二三四五六七八九十"];
const referenceOrder = ["single_choice", "multiple_choice", "fill_blank", "true_false", "short_answer", "essay", "math", "unknown"];
const referenceRoles = {
  title: { after: 240, size: 32, color: "000000", center: true, bold: true },
  section: { after: 120, size: 28, color: "000000", bold: true },
  stem: { after: 40, size: 24 },
  option: { after: 40, size: 24, indent: true },
  answer: { after: 60, size: 24, color: "16A34A", indent: true, labelBold: true },
  explanation: { after: 120, size: 22, color: "2563EB", indent: true, labelBold: true }
};
const referenceFont = { ascii: "宋体", hAnsi: "宋体", eastAsia: "宋体", cs: "宋体" };

function wordLine(value) {
  return stripWebMarks(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replace(/\s*\r?\n\s*/g, " ").trim();
}

function referenceParagraph(role, value, label = "") {
  const style = referenceRoles[role];
  const escape = value => value.replace(/[&<>]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]);
  const run = (text, bold) => "<w:r><w:rPr>" +
    '<w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/>' +
    (bold ? "<w:b/><w:bCs/>" : "") + (style.color ? '<w:color w:val="' + style.color + '"/>' : "") +
    '<w:sz w:val="' + style.size + '"/><w:szCs w:val="' + style.size + '"/></w:rPr>' +
    '<w:t xml:space="preserve">' + escape(text) + "</w:t></w:r>";
  return ImportedXmlComponent.fromXmlString("<w:p><w:pPr>" +
    '<w:spacing w:after="' + style.after + '" w:afterAutospacing="0"/>' +
    (style.indent ? '<w:ind w:left="500"/>' : "") + (style.center ? '<w:jc w:val="center"/>' : "") +
    "</w:pPr>" + (label ? run(label, style.labelBold) : "") + run(wordLine(value), style.bold) + "</w:p>");
}

function answerText(question, answer, compact) {
  if (!answer) return "";
  const value = answer.answer;
  if (compact && question.type === "true_false") {
    const matching = question.options.find(option => option.key === value.trim().toUpperCase());
    const text = matching?.text || value;
    if (/^(对|正确|√|true)$/i.test(text)) return "对";
    if (/^(错|错误|×|false)$/i.test(text)) return "错";
    return text;
  }
  if (compact && ["single_choice", "multiple_choice"].includes(question.type) &&
      /^(?:[A-Z](?:[\s、,，;；]+)?)+$/i.test(value)) {
    const code = value.toUpperCase().replace(/[^A-Z]/g, "");
    if ([...code].every(key => question.options.some(option => option.key === key))) return code;
  }
  return answer.answerContent || value;
}

async function docxPicture(item, maximum) {
  const data = raster(item.data);
  if (!data) return null;
  const bitmap = await createImageBitmap(await (await fetch(data)).blob());
  try {
    const ratio = Math.min(1, maximum / bitmap.width, 520 / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
    return new ImageRun({ type: "png", data: bytes, transformation: { width, height },
      altText: { name: "题目图片", title: item.alt || "题目图片", description: item.alt || "" } });
  } finally { bitmap.close(); }
}

export function topicPath(topics, id) {
  const names = [];
  for (let depth = 0; id && depth < 3; depth++) {
    const topic = topics.find(item => item.id === id);
    if (!topic) break;
    names.unshift(topic.name);
    id = topic.parentId;
  }
  return names.join(" / ");
}

export async function makeWord({ title, questions, topics, explanations, template, groupIds }) {
  const t = normalTemplate(template);
  const exact = Object.entries(normalTemplate(presets[0])).every(([key, value]) =>
    key === "briefExplanation" || key === "explanation" || t[key] === value);
  const children = [];
  const warnings = [];
  const font = { ascii: t.englishFont, hAnsi: t.englishFont, eastAsia: t.chineseFont, cs: t.englishFont };
  const run = { font, size: Math.round(t.size * 2) };
  const spacing = { line: Math.round(t.line * 240), after: Math.round(t.after * 20) };
  const para = (value, options = {}, style = {}) => new Paragraph({
    spacing, ...options, children: visibleText(value, { ...run, ...style })
  });
  const heading = (value, level = HeadingLevel.HEADING_1, options = {}) =>
    para(value, { heading: level, ...options }, { bold: true, color: "000000", size: Math.round(t.headingSize * 2) });
  if (t.cover) {
    children.push(para(title, { spacing: { before: 3200, after: 400 }, alignment: AlignmentType.CENTER },
      { bold: true, size: Math.round(t.headingSize * 3) }));
    children.push(para(productName, { alignment: AlignmentType.CENTER }));
  }
  if (t.toc) {
    children.push(para("目录", { pageBreakBefore: t.cover }, { bold: true, size: Math.round(t.headingSize * 2) }));
    children.push(new TableOfContents("目录", { hyperlink: true, headingStyleRange: "1-2" }));
  }
  children.push(exact ? referenceParagraph("title", title) : para(title, { heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER,
    pageBreakBefore: t.cover || t.toc, spacing: { after: 240 } },
  { bold: true, color: "000000", size: Math.round((t.headingSize + 2) * 2) }));

  const groups = new Map();
  for (const question of questions) {
    const group = t.grouped ? topicPath(topics, question.topicIds.find(id => !groupIds?.size || groupIds.has(id))) || "未分类"
      : (typeOrder.includes(question.type) ? question.type : "unknown");
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(question);
  }
  const orderedGroups = t.grouped ? [...groups] : (exact ? referenceOrder : typeOrder)
    .filter(key => groups.has(key)).map(key => [key, groups.get(key)]);
  let index = 0;
  for (const [section, [group, rows]] of orderedGroups.entries()) {
    const category = t.grouped ? group : typeLabel[group];
    if (exact) children.push(referenceParagraph("section", sectionNumber[referenceOrder.indexOf(group)] + "、" +
      category + "（本大题共" + rows.length + "小题）"));
    else children.push(heading((sectionNumber[section] || String(section + 1)) + "、" + category + "（共" + rows.length + "题）",
      HeadingLevel.HEADING_1, { spacing: { before: section ? 180 : 0, after: 120 } }));
    for (const question of rows) {
      index++;
      const prefix = { arabic: `${index}. `, question: `第 ${index} 题 `, none: "" }[t.numbering];
      const explanation = explanations.find(item => item.questionId === question.id);
      const answer = preferred(question);
      const indent = { left: 500 };
      const compactOptions = { indent, spacing: { ...spacing, after: 40 } };
      const conventionalJudgment = question.type === "true_false" && question.options.every(option =>
        /^(对|正确|√|true|错|错误|×|false)$/i.test(option.text));
      const optionRows = t.options && !conventionalJudgment ? question.options : [];
      const stem = questionStem(question);
      if (t.question) children.push(exact ? referenceParagraph("stem", stem || question.title || "图片题", prefix)
        : para(prefix + (stem || question.title || "图片题"), {
        spacing: { ...spacing, before: 100, after: 45 }
      }));
      for (const option of optionRows) {
        children.push(exact ? referenceParagraph("option", option.text, option.key + ". ")
          : para(`${option.key}. ${option.text}`, compactOptions));
      }
      if (t.question) {
        for (const table of question.tables) {
          const width = Math.max(...table.map(row => row.length));
          if (!width) continue;
          children.push(new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: table.map((row, rowIndex) => new TableRow({
              tableHeader: rowIndex === 0, children: Array.from({ length: width }, (_, col) =>
                new TableCell({ children: [para(row[col] ?? "")] }))
            }))
          }));
        }
      }
      if (t.images) for (const item of question.images) {
        const picture = await docxPicture(item, (210 - 2 * t.margin) * 3.77).catch(() => null);
        const caption = [item.option ? `选项 ${item.option}` : "", item.alt].filter(Boolean).join(" · ");
        if (picture) {
          if (caption) children.push(para(caption));
          children.push(new Paragraph({ children: [picture], spacing }));
        } else {
          warnings.push(`第 ${index} 题有图片无法嵌入`);
          children.push(para([`[图片未嵌入]`, caption, item.url].filter(Boolean).join(" ")));
        }
      }
      const reviewed = /考试复习/.test(template.mode ?? "");
      const detail = reviewed ? explanation?.steps || explanation?.explanation : explanation?.explanation;
      const provenance = [t.origin && answer ? origins[answer.origin] : "", answer?.uncertain ? "待核验" : ""].filter(Boolean);
      if (t.answer && answer) {
        const suffix = provenance.length ? "（" + provenance.join(" · ") + "）" : "";
        children.push(exact ? referenceParagraph("answer", answerText(question, answer, true), "答案：")
          : para("答案：" + answerText(question, answer, t.options) + suffix,
          { ...compactOptions, spacing: { ...compactOptions.spacing, before: question.tables.length ? 70 : 0 } },
          { color: t.color, bold: t.answerStyle === "bold", italics: t.answerStyle === "italic" }));
      } else if (t.origin && answer) {
        children.push(para("答案来源：" + provenance.join(" · "), compactOptions));
      }
      const note = { color: "2563EB", size: Math.round(Math.max(6, t.size - 1) * 2) };
      const brief = answer?.reasoning || question.answers.findLast(item => item.origin === "ai" && item.reasoning)?.reasoning;
      if (t.briefExplanation && brief) {
        children.push(exact ? referenceParagraph("explanation", brief, "简洁解析：")
          : para("简洁解析：" + brief, { indent, spacing }, note));
      }
      if (t.explanation) {
        if (exact) {
          const text = [detail, explanation?.steps].filter((part, i) => part && (!i || !detail?.includes(part))).join(" ");
          if (text) children.push(referenceParagraph("explanation", text, "解析："));
        } else {
          if (detail) children.push(para(`${reviewed ? "核心步骤" : "解析"}：${detail}`, { indent, spacing }, note));
          if (!reviewed && explanation?.steps && explanation.steps !== detail) {
            children.push(para(`步骤：${explanation.steps}`, { indent, spacing }, note));
          }
          if (explanation?.uncertain) children.push(para("解析待核验", compactOptions, note));
        }
      }
      if (t.topics) {
        const linked = question.topicIds.map(id => topicPath(topics, id)).filter(Boolean);
        if (linked.length) children.push(para(`知识点：${linked.join("；")}`));
      }
      if (t.formulas) {
        const formulas = new Set([...question.formulas, ...(explanation?.formulas || []),
          ...topics.filter(topic => question.topicIds.includes(topic.id)).flatMap(topic => topic.formulas)]);
        for (const formula of formulas) {
          if (!stem.includes(formula) && !question.options.some(option => option.text.includes(formula))) {
            children.push(para(`公式：${formula}`, { indent, spacing }));
          }
        }
      }
      if (t.pitfalls && explanation?.pitfalls) children.push(para(`易错点：${explanation.pitfalls}`));
    }
  }
  const margin = twip(t.margin);
  const footer = new Paragraph({
    alignment: AlignmentType.CENTER, children: [
      ...visibleText(t.footer, run), ...(t.page ? [new TextRun({ ...run, children: [t.footer ? "  " : "", PageNumber.CURRENT] })] : [])
    ]
  });
  const doc = new Document({
    title, creator: productName, features: exact ? undefined : { updateFields: true },
    styles: { default: { document: exact ? { run: { font: referenceFont, size: 24, language: { value: "zh-CN", eastAsia: "zh-CN" } } }
      : { run, paragraph: { spacing } } } },
    sections: [{
      properties: { page: { size: { width: twip(210), height: twip(297) },
        margin: { top: margin, bottom: margin, left: margin, right: margin,
          ...(exact ? { header: 708, footer: 708, gutter: 0 } : {}) } } },
      headers: t.header ? { default: new Header({ children: [para(t.header, { alignment: AlignmentType.CENTER })] }) } : undefined,
      footers: t.footer || t.page ? { default: new Footer({ children: [footer] }) } : undefined,
      children
    }]
  });
  return { blob: await Packer.toBlob(doc), warnings: [...new Set(warnings)] };
}
