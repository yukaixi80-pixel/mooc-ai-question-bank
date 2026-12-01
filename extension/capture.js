(() => {
  const chaoxing = /(?:^|\.)(?:chaoxing|xuexitong)\.com$/i.test(location.hostname);
  const roots = chaoxing ? ".questionLi,.TiMu,.exam-question,.mark_item:has(.qtContent,.mark_name)" : [
    "[data-question-id]", "[data-question-type]", ".u-questionItem", ".m-choiceQuestion",
    ".m-question", ".u-question", ".j-question", ".question-item", ".questionItem",
    ".m-quizQuestion", ".m-subjectiveQuestion", ".m-fillBlankQuestion", ".subject-item",
    ".question_item", ".quiz-question", ".timu", ".ti-item"
  ].join(",");
  const stemSelector = chaoxing ? ".qtContent,.mark_name,.Zy_TItle,.seeTitle,.question-title" :
    "[data-question-stem],.j-title,.j-stem,.question-stem,.question-title,.questionTitle,.Stem,.q-stem,.u-question-title,.f-richEditorText";
  const optionSelector = "[data-option],.j-option,.u-option,.option-item,.choice-item,.select-item,.answer-item,[role=radio],[role=checkbox]";
  const chaoxingOptions = ".stem_answer li,.Zy_ulTop > li,li.workTextWrap,li.qtDetail,.answerBg,.answer_bg,.mark_letter,.answerOption,.answer-option,.option-item,li[data-letter],label.option";
  const controls = 'input[type=radio],input[type=checkbox],input[type=text],textarea,[contenteditable=true]';
  const omit = 'script,style,noscript,template,button,input,textarea,select,[contenteditable=true],[hidden],[aria-hidden=true],.j-answer,.j-analysis,.answer,.analysis,.explanation,.correct-answer,.MathJax_Preview,mjx-assistive-mml' +
    (chaoxing ? ",.mark_answer,.Py_answer,.analysisDiv,.rightAnswerContent,.myAnswerContent,.newZy_TItle,.type_tit" : "");
  const textOf = node => (node?.innerText ?? "").replace(/\u00a0/g, " ").trim();

  function shown(node) {
    for (let current = node; current; current = current.parentElement) {
      const style = current.ownerDocument.defaultView.getComputedStyle(current);
      if (current.hidden || current.getAttribute("aria-hidden") === "true" || style.display === "none" ||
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

  function parts(root) {
    const find = selector => [...root.querySelectorAll(selector)].filter(shown);
    const inputs = [...root.querySelectorAll("input[type=radio],input[type=checkbox],[role=radio],[role=checkbox]")]
      .filter(item => shown(item) || shown(item.closest("label") || item.labels?.[0] || item.parentElement));
    const labels = inputs.map(input => input.closest("label") || input.labels?.[0] ||
      input.closest(optionSelector) || input.parentElement).filter(item => item && item !== root && root.contains(item) && shown(item));
    const siteOptions = chaoxing ? find(chaoxingOptions).filter(item => !item.closest(omit)) : [];
    const outerOptions = siteOptions.filter(item => !siteOptions.some(other => other !== item && other.contains(item)));
    const candidates = outerOptions.length ? outerOptions : labels.length ? labels : find(optionSelector).filter(item =>
      /^[A-Z][.．、:：)]/.test(textOf(item)) || item.matches("[data-option],[role=radio],[role=checkbox]"));
    const optionNodes = [...new Set(candidates)].filter(item => !candidates.some(other => other !== item && item.contains(other)));
    const headers = find(stemSelector).filter(item => !optionNodes.some(option => option.contains(item) || item.contains(option)));
    const header = chaoxing ? headers.find(item => item.matches(".qtContent")) ?? headers[0] : headers[0];
    const optionData = optionNodes.slice(0, 40).map((node, index) => ({
      ...rich(node, index < 26 ? String.fromCharCode(65 + index) : String(index + 1)),
      text: plain(node, [], false).replace(/^[A-Z]\s*[.．、:：)）]\s*/, "")
    }));
    const rawStem = header ? plain(header, [], false) : plain(root, optionNodes, false);
    const counter = rawStem.match(/^\s*(?:第\s*)?(\d{1,5})\s*[.．、):：题]\s*(?!\d)/) ||
      rawStem.match(/^(?:第[ \t]*)?(\d{1,5})[ \t]*\n+(?=[ \t]*(?:单选|多选|判断|填空|简答|论述|计算|证明))/);
    const number = counter?.[1] ||
      textOf(root.querySelector(".j-index,.question-number,[data-question-number],.Zy_TItle > i.fl")).match(/\d+/)?.[0] || "";
    const stemText = counter ? rawStem.slice(counter[0].length) : rawStem;
    const stem = (chaoxing ? stemText.replace(/^\s*[【[(（]\s*(?:单项选择|多项选择|不定项选择|单选|多选|判断|填空|简答|问答|论述)题?\s*[】\])）]\s*/, "") : stemText) ||
      ((header || root).querySelector("table") ? "见下表。" : "");
    const title = textOf(root.querySelector(".j-type,.question-type,.type,[data-type-label],.newZy_TItle") ||
      (chaoxing ? root.closest(".mark_item")?.querySelector(".type_tit") : null)).slice(0, 60);
    const match = [
      [/多选|多项选择|不定项/, "multiple_choice"], [/单选|单项选择/, "single_choice"], [/判断|是非/, "true_false"],
      [/填空/, "fill_blank"], [/论述/, "essay"], [/简答|问答/, "short_answer"], [/计算|证明|数学题/, "math"]
    ].find(([pattern]) => pattern.test(title + " " + (chaoxing ? rawStem : stem).slice(0, 24)));
    const dataType = root.getAttribute("data-question-type");
    const typeId = /^(single_choice|multiple_choice|true_false|fill_blank|short_answer|essay|math)$/.test(dataType || "") ? dataType : "";
    let type = typeId || match?.[1] || "unknown";
    const infer = !typeId && !match;
    if (infer && inputs.some(input => input.matches("[type=checkbox],[role=checkbox]"))) type = "multiple_choice";
    else if (infer && optionData.length === 2 && optionData.every(item => /^(正确|错误|对|错|√|×|是|否|true|false)$/i.test(item.text))) type = "true_false";
    else if (infer && optionData.length > 1) type = "single_choice";
    else if (infer && find("input[type=text]").length) type = "fill_blank";
    else if (infer && find("textarea,[contenteditable=true]").length) type = "short_answer";
    const content = [rich(root, "", optionNodes), ...optionData];
    const images = content.flatMap(item => item.images).slice(0, 8);
    if (!stem && !images.length) return null;
    if (!header && !inputs.length && !optionData.length && !find(controls).length && infer && !images.length) return null;
    const official = find("[data-official-answer],.correct-answer,.j-correctAnswer,.standard-answer" +
      (chaoxing ? ",.mark_answer .mark_key,.Py_answer" : ""))
      .map(textOf).find(value => /^(?:正确答案|参考答案|标准答案)\s*[:：]/.test(value));
    const officialValue = (chaoxing ? find(".mark_answer .rightAnswerContent").map(textOf).filter(Boolean).join("；") : "") ||
      official?.replace(/^[^:：]+[:：]\s*/, "").split(/(?:我的答案|答案解析|本题得分)\s*[:：]/, 1)[0].trim();
    const doc = root.ownerDocument;
    return {
      sourceId: root.getAttribute("data-question-id") || root.getAttribute("data-questionid") ||
        (chaoxing && /^question\d+$/i.test(root.id) ? root.id : ""),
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
  let timer;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => chrome.runtime.sendMessage({ type: "MOOC_DIRTY" }).catch(() => {}), 350);
  };
  function scan(doc, report) {
    if (!observed.has(doc)) {
      observed.add(doc);
      new MutationObserver(changed).observe(doc.documentElement, {
        childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ["src", "hidden", "aria-hidden", "class", "style"]
      });
      doc.addEventListener("load", changed, true);
    }
    const candidates = [...doc.querySelectorAll(roots)].filter(shown);
    const questions = candidates.filter(root => !candidates.some(other => other !== root && root.contains(other)));
    let rows = questions.slice(0, 120).flatMap(root => {
      if (chaoxing && [root, ...root.querySelectorAll(".font-cxsecret,[class*='font-cxsecret']")].some(item =>
        item.matches("[class*='font-cxsecret']") && !item.closest(omit) && shown(item) && textOf(item))) {
        report.unreadable++;
        return [];
      }
      const row = parts(root);
      return row ? [row] : [];
    });
    if (!chaoxing && !rows.length) {
      const fallback = [...doc.querySelectorAll(controls)].filter(shown).map(input =>
        input.closest("fieldset,.question,.subject,.quiz-question,[role=group],li[data-id]")).filter(Boolean);
      rows = [...new Set(fallback)].slice(0, 120).map(parts).filter(Boolean);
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
        const report = { unreadable: 0 };
        reply({ rows: scan(document, report), unreadable: report.unreadable });
      } catch { reply({ error: "无法读取当前页面结构" }); }
    }
  });
  observed.add(document);
  new MutationObserver(changed).observe(document.documentElement, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ["src", "hidden", "aria-hidden", "class", "style"]
  });
  document.addEventListener("load", changed, true);
  window.addEventListener("hashchange", changed);
})();
