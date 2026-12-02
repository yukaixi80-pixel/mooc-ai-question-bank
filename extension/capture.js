(() => {
  const chaoxing = /(?:^|\.)(?:chaoxing|xuexitong)\.com$/i.test(location.hostname);
  const roots = chaoxing ? ".questionLi,.TiMu,.exam-question,.stem_answer:has(.stem,.mark_name,.Zy_TItle),.mark_item:has(.qtContent,.mark_name)" : [
    "[data-question-id]", "[data-question-type]", ".u-questionItem", ".m-choiceQuestion",
    ".m-question", ".u-question", ".j-question", ".question-item", ".questionItem",
    ".m-quizQuestion", ".m-subjectiveQuestion", ".m-fillBlankQuestion", ".subject-item",
    ".question_item", ".quiz-question", ".timu", ".ti-item"
  ].join(",");
  const stemSelector = chaoxing ? ".qtContent,.mark_name,.Zy_TItle,.seeTitle,.question-title,.stem" :
    "[data-question-stem],.j-title,.j-stem,.question-stem,.question-title,.questionTitle,.Stem,.q-stem,.u-question-title";
  const optionSelector = "[data-option],.j-option,.u-option,.option-item,.choice-item,.select-item,.answer-item,[role=radio],[role=checkbox]";
  const newExamQuestion = '[class*="__moocQuestionContainer__"][class*="__examQuestion__"]';
  const newExamOption = '[class*="__optionBody__"]';
  const newExamResult = '[class*="__newExamBody__"][class*="__examResultLayout__"]';
  const reviewOptions = ".j-choice,.j-answerList li,.option-list li,li[data-letter],[role=option]";
  const chaoxingOptions = ".answerList li,.stem_answer li,.Zy_ulTop > li,li.workTextWrap,li.qtDetail,.answerBg,.answer_bg,.mark_letter:not(:has(> li)),.mark_letter > li,.answerOption,.answer-option,.option-item,li[data-letter],label.option";
  const reviewRoots = ".m-exam-question,.exam-question,.paper-question,.question-block,fieldset,.question,.subject,li[data-id]," + newExamQuestion;
  const reviewStems = '.j-questionTitle,.j-questionStem,.question-content,.questionContent,.subject-title,[class*="__questionInfo__"]';
  const reviewHeadings = "legend,h3,h4";
  const examRoute = /(?:^|\/)(?:exam(?:object|subjective|paper|detail|answer|result|review)?|exam[-_](?:paper|detail|answer|result|review))(?=\/|$)/i;
  const reviewRoute = /(?:^|\/)(?:exam[-_]?(?:result|review)|(?:exam|examobject|examsubjective|exampaper)\/(?:result|review))(?=\/|$)/i;
  const officialSelector = "[data-official-answer],.correct-answer,.j-correctAnswer,.standard-answer";
  const controls = 'input[type=radio],input[type=checkbox],input[type=text],textarea,[contenteditable=true]';
  const omit = 'script,style,noscript,template,button,input,textarea,select,[contenteditable=true],[hidden],.j-answer,.j-analysis,.answer,.analysis,.explanation,.my-answer,.user-answer,.j-userAnswer,.j-myAnswer,.MathJax_Preview,mjx-assistive-mml,' + officialSelector +
    (chaoxing ? ",.mark_answer,.newAnswerBx,.Py_answer,.analysisDiv,.rightAnswerContent,.myAnswerContent,.newZy_TItle,.type_tit,.blankList2,.subEditor,.edui-editor" : "");
  const secretFontMarker = "[class*='font-cxsecret']";
  const cxVisualOptions = ":is(.TiMu,.questionLi) ul.Zy_ulTop.qtDetail";
  const cxVisualAria = cxVisualOptions + "," + cxVisualOptions + " > li > a.fl";
  const textOf = node => (node?.innerText ?? "").replace(/\u00a0/g, " ").trim();

  function shown(node) {
    for (let current = node; current; current = current.parentElement) {
      const style = current.ownerDocument.defaultView.getComputedStyle(current);
      // The graded Chaoxing option list is visible but deliberately excluded from accessibility.
      const ariaHidden = current.getAttribute("aria-hidden") === "true" && !(chaoxing && current.matches(cxVisualAria));
      if (current.hidden || ariaHidden || style.display === "none" ||
          style.visibility !== "visible" || style.opacity === "0") return false;
    }
    return true;
  }

  function plain(node, exclude = [], keepTables = true) {
    const chunks = [];
    function walk(current) {
      if (current.nodeType === 3) { chunks.push(current.nodeValue); return; }
      if (current.nodeType !== 1 || current.matches(omit) || exclude.includes(current) || !shown(current)) return;
      if (!keepTables && current.matches("table")) { chunks.push("\n"); return; }
      if (current.matches("img")) { chunks.push(current.alt || ""); return; }
      const block = current.matches("br,p,div,li,table,tr,td,th,h1,h2,h3,section");
      if (block) chunks.push("\n");
      for (const child of current.childNodes) walk(child);
      if (block) chunks.push("\n");
    }
    walk(node);
    return chunks.join("").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 30000);
  }

  function rich(node, option = "", exclude = []) {
    const all = selector => [...node.querySelectorAll(selector)]
      .filter(item => shown(item) && !exclude.some(group => group.contains(item)) && !item.closest(omit));
    const images = all("img").slice(0, 8).map(img => {
      const url = img.currentSrc || img.src || "";
      let data = /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(url) ? url : "";
      if (!data && img.complete && img.naturalWidth) {
        try {
          // This canvas is detached. Tainted images remain URL references.
          const canvas = img.ownerDocument.createElement("canvas");
          const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          data = canvas.toDataURL("image/png");
        } catch {}
      }
      return { url: url.startsWith("https:") ? url : "", data: data.length < 2_800_000 ? data : "", alt: img.alt, option };
    });
    const formulas = all("math,.katex,mjx-container,[data-latex],[data-tex]").map(item =>
      item.querySelector('annotation[encoding="application/x-tex"]')?.textContent ||
      item.getAttribute("data-latex") || item.getAttribute("data-tex") || plain(item));
    const tables = all("table").slice(0, 6).map(table =>
      [...table.rows].slice(0, 40).filter(shown).map(row => [...row.cells].slice(0, 16).filter(shown).map(cell => plain(cell))));
    return { images, formulas: [...new Set(formulas.filter(Boolean))].slice(0, 35), tables };
  }

  function parts(root, review = false) {
    const find = selector => [...root.querySelectorAll(selector)].filter(shown);
    const newExam = review && root.matches(newExamQuestion);
    const inputs = [...root.querySelectorAll("input[type=radio],input[type=checkbox],[role=radio],[role=checkbox]")]
      .filter(item => shown(item) || shown(item.closest("label") || item.labels?.[0] || item.parentElement));
    const labels = inputs.map(input => input.closest("label") || input.labels?.[0] ||
      input.closest(optionSelector) || input.parentElement).filter(item => item && item !== root && root.contains(item) && shown(item));
    const siteOptions = (chaoxing ? find(chaoxingOptions) : newExam ? find(newExamOption) : [])
      .filter(item => !item.closest(omit));
    const outerOptions = siteOptions.filter(item => !siteOptions.some(other => other !== item && other.contains(item)));
    const candidates = outerOptions.length ? outerOptions : labels.length ? labels :
      find(review ? optionSelector + "," + reviewOptions : optionSelector).filter(item =>
        !item.closest(omit) && (/^[A-Z]\s*[.．、:：)）]/.test(textOf(item)) ||
          item.matches("[data-option],li[data-letter],[role=radio],[role=checkbox],[role=option]")));
    const optionNodes = [...new Set(candidates)].filter(item => !candidates.some(other => other !== item && item.contains(other)));
    const headers = selector => find(selector).filter(item => !item.closest(omit) &&
      !optionNodes.some(option => option.contains(item) || item.contains(option)));
    const primaryHeaders = headers(stemSelector);
    const header = (chaoxing ? primaryHeaders.find(item => item.matches(".qtContent") && plain(item)) : null) ??
      primaryHeaders.find(item => plain(item) || item.querySelector("img,table,math")) ??
      (review ? headers(reviewStems)[0] ?? headers(reviewHeadings)[0] : null) ??
      (!chaoxing ? headers(".f-richEditorText")[0] : null);
    const optionData = optionNodes.slice(0, 40).map((node, index) => ({
      ...rich(node, index < 26 ? String.fromCharCode(65 + index) : String(index + 1)),
      text: plain(node, [], false).replace(/^[A-Z]\s*[.．、:：)）]\s*/, "")
    }));
    const rawStem = header ? plain(header, [], false) : plain(root, optionNodes, false);
    const counter = rawStem.match(/^\s*(?:第\s*)?(\d{1,5})\s*[.．、):：题]\s*(?!\d)/) ||
      rawStem.match(/^(?:第[ \t]*)?(\d{1,5})[ \t]*\n+(?=[ \t]*(?:单选|多选|判断|填空|简答|论述|计算|证明))/);
    const number = counter?.[1] ||
      (newExam ? textOf(find('[class*="__questionBaseInfo__"] [class*="__index__"]')[0]).match(/^\d+/)?.[0] : "") ||
      textOf(root.querySelector(".j-index,.question-number,[data-question-number],.Zy_TItle > i.fl")).match(/\d+/)?.[0] || "";
    const stemText = counter ? rawStem.slice(counter[0].length) : rawStem;
    const typePrefix = chaoxing && stemText.match(/^\s*[【[(（]\s*([^】\])）]{1,20})\s*[】\])）]\s*/);
    const stem = (typePrefix && /题$|^名词解释$/.test(typePrefix[1].trim()) ? stemText.slice(typePrefix[0].length) : stemText) ||
      ((header || root).querySelector("table") ? "见下表。" : "");
    const title = (textOf(find(".j-type,.question-type,.type,[data-type-label],.newZy_TItle" +
      (review ? ",legend" : ""))[0]) ||
      (chaoxing ? root.getAttribute("typename") || textOf(root.closest(".mark_item")?.querySelector(".type_tit")) : "")).slice(0, 60);
    const match = [
      [/多选|多项选择|不定项/, "multiple_choice"], [/单选|单项选择/, "single_choice"], [/判断|是非/, "true_false"],
      [/填空|完形/, "fill_blank"], [/论述|作文|写作/, "essay"], [/简答|问答|名词解释|材料分析|翻译/, "short_answer"], [/计算|证明|数学题/, "math"]
    ].find(([pattern]) => pattern.test([title, typePrefix?.[1],
      newExam ? textOf(find('[class*="__questionBaseInfo__"] .ant-tag')[0]) : !chaoxing ? stem.slice(0, 24) : ""].join(" ")));
    const dataType = root.getAttribute("data-question-type");
    const typeId = /^(single_choice|multiple_choice|true_false|fill_blank|short_answer|essay|math)$/.test(dataType || "") ? dataType : "";
    let type = typeId || match?.[1] || "unknown";
    const infer = !typeId && !match;
    if (infer && chaoxing && find(".answerList.panduan").length) type = "true_false";
    else if (infer && (inputs.some(input => input.matches("[type=checkbox],[role=checkbox]")) ||
      chaoxing && find(".answerList.multiChoice").length)) type = "multiple_choice";
    else if (infer && optionData.length === 2 && optionData.every(item => /^(正确|错误|对|错|√|×|是|否|true|false)$/i.test(item.text))) type = "true_false";
    else if (infer && optionData.length > 1) type = "single_choice";
    else if (infer && find("input[type=text]" + (chaoxing ? ",.blankList2" : "")).length) type = "fill_blank";
    else if (infer && find("textarea,[contenteditable=true]" + (chaoxing ? ",.subEditor,.edui-editor" : "")).length) type = "short_answer";
    const content = [rich(root, "", optionNodes), ...optionData];
    const images = content.flatMap(item => item.images).slice(0, 8);
    if (!stem && !images.length) return null;
    if (!header && !inputs.length && !optionData.length && !find(controls).length && infer && !images.length) return null;
    const official = find(officialSelector +
      (chaoxing ? ",.mark_answer .mark_key,.Py_answer" : ""))
      .map(textOf).find(value => /^(?:正确答案|参考答案|标准答案)\s*[:：]/.test(value));
    const officialValue = (chaoxing ? find(".mark_answer .rightAnswerContent").map(textOf).filter(Boolean).join("；") : "") ||
      official?.replace(/^[^:：]+[:：]\s*/, "").split(/(?:我的答案|答案解析|本题得分)\s*[:：]/, 1)[0].trim();
    const doc = root.ownerDocument;
    return {
      sourceId: root.getAttribute("data-question-id") || root.getAttribute("data-questionid") ||
        (chaoxing && /^question\d+$/i.test(root.id) || newExam && /^\d+$/.test(root.id) ? root.id : ""),
      number, title, type, stem, options: optionData.map(item => item.text), images,
      formulas: [...new Set(content.flatMap(item => item.formulas))], tables: content.flatMap(item => item.tables),
      course: textOf(doc.querySelector(".course-title,.j-courseTitle,.courseName,[data-course-name]")) ||
        doc.title.replace(/\s*[_|–-]\s*(?:中国大学MOOC|爱课程).*$/, "").slice(0, 200),
      url: doc.location.href, capturedAt: new Date().toISOString(),
      incomplete: type === "unknown" || !stem || images.some(image => !image.data) ||
        (["single_choice", "multiple_choice"].includes(type) && optionData.length < 2),
      answers: officialValue ? [{ origin: "official", answer: officialValue }] : []
    };
  }

  const observed = new WeakSet();
  const observedAttributes = ["src", "hidden", "aria-hidden", "class", "style", "disabled", "readonly", "aria-disabled", "contenteditable"];
  let timer;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => chrome.runtime.sendMessage({ type: "MOOC_DIRTY" }).catch(() => {}), 350);
  };
  function examState(doc) {
    if (chaoxing) return "";
    const { pathname, hash } = doc.location;
    const routes = [pathname, hash.slice(1).split("?")[0]];
    const visible = selector => [...doc.querySelectorAll(selector)].filter(shown);
    if (/^\/mooc\/main\/newExam\/?$/i.test(pathname)) {
      const result = visible(newExamResult)[0];
      const acceptingAnswers = visible(newExamQuestion + ' :is(input:not([type=hidden]),textarea,[contenteditable=true])')
        .some(node => !node.matches(":disabled,[readonly],[aria-disabled=true]"));
      return result && !acceptingAnswers ? "review" : "in-progress";
    }
    const completed = visible("[data-exam-status],.exam-status,.j-examStatus,.j-exam-status,h1,h2,[role=status]")
      .some(node => /^(?:(?:考试|试卷|答卷)?(?:已交卷|已提交|已批改)|提交成功|交卷成功|查看试卷|答卷详情|考试回顾|试卷回顾)[。！!]?$/.test(textOf(node)) ||
        /^(?:graded|submitted|review|finished|completed)$/i.test(node.getAttribute("data-exam-status") || ""));
    const reviewing = routes.some(route => reviewRoute.test(route)) || completed ||
      visible("[data-exam-review],.exam-review,.exam-result,.m-examReview,.m-examResult").length > 0;
    const exam = routes.some(route => examRoute.test(route));
    const submitting = visible("button,a,[role=button],input[type=submit]").some(node => {
      if (node.matches(":disabled,[aria-disabled=true]")) return false;
      const label = textOf(node) || (node.matches("input") ? node.value : "");
      return /^(?:确认交卷|立即交卷|提交试卷|提交考试)$/.test(label) || (exam && label === "交卷");
    });
    if (submitting || (exam && !reviewing)) return "in-progress";
    return reviewing ? "review" : "";
  }

  function scan(doc, report) {
    if (!observed.has(doc)) {
      observed.add(doc);
      new MutationObserver(changed).observe(doc.documentElement, {
        childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: observedAttributes
      });
      doc.addEventListener("load", changed, true);
    }
    const exam = examState(doc);
    if (exam === "in-progress") {
      report.examInProgress = true;
      return [];
    }
    const review = exam === "review";
    const candidates = [...doc.querySelectorAll(review ? roots + "," + reviewRoots : roots)].filter(root =>
      shown(root) && !root.closest(omit) && (root.matches(roots) ||
        [...root.querySelectorAll([stemSelector, reviewStems, reviewHeadings].join(","))]
          .some(node => shown(node) && !node.closest(omit))));
    const questions = candidates.filter(root => !candidates.some(other => other !== root && root.contains(other)));
    let rows = questions.slice(0, 120).flatMap(root => {
      // Completed chapter quizzes can retain the class while rendering ordinary text.
      if (chaoxing && [root, ...root.querySelectorAll(secretFontMarker)].some(item => {
        if (!item.matches(secretFontMarker) || item.closest(omit) || !shown(item)) return false;
        const visible = plain(item);
        const { fontFamily } = item.ownerDocument.defaultView.getComputedStyle(item);
        return /\p{Co}/u.test(visible) || (visible && /cxsecret/i.test(fontFamily.split(",")[0]));
      })) {
        report.unreadable++;
        return [];
      }
      const row = parts(root, review);
      return row ? [row] : [];
    });
    if (!chaoxing && !rows.length) {
      const fallback = [...doc.querySelectorAll(controls)].filter(shown).map(input =>
        input.closest("fieldset,.question,.subject,.quiz-question,[role=group],li[data-id]")).filter(Boolean);
      rows = [...new Set(fallback)].slice(0, 120).map(root => parts(root, review)).filter(Boolean);
    }
    for (const frame of doc.querySelectorAll("iframe")) {
      try {
        if (shown(frame) && frame.getClientRects().length && frame.clientWidth && frame.clientHeight &&
            frame.contentDocument && frame.contentDocument.location.origin === doc.location.origin) {
          rows.push(...scan(frame.contentDocument, report));
        }
      } catch {}
    }
    // Keep extension messaging under Chromium's size limit on image-heavy assessments.
    let imageBytes = 0;
    return rows.slice(0, 120).map(row => ({
      ...row, images: row.images.map(image => {
        imageBytes += image.data.length;
        return imageBytes > 12_000_000 ? { ...image, data: "" } : image;
      })
    }));
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id === chrome.runtime.id && message?.type === "MOOC_SCAN") {
      try {
        const report = { unreadable: 0, examInProgress: false };
        const rows = scan(document, report);
        reply({ ...report, rows: report.examInProgress ? [] : rows });
      } catch { reply({ error: "无法读取当前页面结构" }); }
    }
  });
  observed.add(document);
  new MutationObserver(changed).observe(document.documentElement, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: observedAttributes
  });
  document.addEventListener("load", changed, true);
  window.addEventListener("hashchange", changed);
})();
