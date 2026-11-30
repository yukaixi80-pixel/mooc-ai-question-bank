export function node(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else if (key === "className" || key in element) element[key] = value;
    else element.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) if (child != null) element.append(child);
  return element;
}

export const field = (name, input) => node("label", { className: "field" }, name, input);
export const input = (value = "", attrs = {}) => node("input", { value, ...attrs });
export const area = (value = "", rows = 3) => node("textarea", { value, rows, maxLength: 30000 });
export const button = (name, onclick, className = "secondary") =>
  node("button", { type: "button", className, onclick }, name);
export const bar = (...items) => node("div", { className: "bar" }, items);
export const sheet = (...items) => node("section", { className: "sheet" }, items);
export const cols = (...items) => node("div", { className: "cols" }, items);
export const muted = text => node("p", { className: "muted" }, text);
export const check = (name, checked = false) => {
  const control = input("", { type: "checkbox", checked });
  return { control, label: node("label", { className: "check" }, control, name) };
};
export const select = (items, value, multiple = false) => {
  const selected = new Set(Array.isArray(value) ? value : [value]);
  const menu = node("select", { multiple }, items.map(([id, name]) =>
    node("option", { value: id, selected: selected.has(id) }, name)));
  if (!multiple && selected.has("")) menu.value = "";
  return menu;
};
export const chosen = menu => [...menu.selectedOptions].map(item => item.value);

export function download(value, name, mime) {
  const blob = value instanceof Blob ? value : new Blob([value], { type: mime });
  const url = URL.createObjectURL(blob);
  node("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export const filename = name => String(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 90) || "MOOC题库";
