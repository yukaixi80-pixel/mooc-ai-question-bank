import { raster, safeUrl } from "./model.js";

export function missingImageOrigins(questions) {
  return [...new Set(questions.flatMap(row => row.images)
    .filter(item => !item.data && item.url).map(item => new URL(item.url).origin + "/*"))];
}

export async function prepareImages(question) {
  const images = [];
  for (const item of question.images) {
    if (item.data || !item.url) { images.push(item); continue; }
    const url = safeUrl(item.url);
    try {
      if (!url || !await chrome.permissions.contains({ origins: [new URL(url).origin + "/*"] })) {
        images.push(item);
        continue;
      }
      const response = await fetch(url, {
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000)
      });
      if (!response.ok || !/^image\/(?:png|jpeg|gif|webp)(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
        images.push(item);
        continue;
      }
      const max = 2_000_000;
      const reader = response.body.getReader();
      const chunks = [];
      let bytes = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.length;
          if (bytes > max) throw new Error("图片文件过大");
          chunks.push(value);
        }
      } finally { await reader.cancel().catch(() => {}); }
      const blob = new Blob(chunks, { type: response.headers.get("content-type").split(";")[0] });
      const data = await new Promise((resolve, reject) => {
        const file = new FileReader();
        file.onload = () => resolve(file.result);
        file.onerror = reject;
        file.readAsDataURL(blob);
      });
      images.push({ ...item, data: raster(data) });
    } catch { images.push(item); }
  }
  return { ...question, images };
}
