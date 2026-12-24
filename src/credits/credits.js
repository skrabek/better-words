// Shows the license files that ship with the extension, so the credits page
// and DATA-LICENSES.md can't drift apart. DATA-LICENSES.md is Markdown; the
// little it uses (headings, paragraphs, a table, links, bold, code) is drawn
// here as ordinary page elements, built as DOM nodes, never as HTML text.
const el = (tag, attrs = {}, children = []) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};

/** Inline Markdown: [links](url), **bold** and `code`; everything else is text. */
function inline(text) {
  const out = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|`([^`]+)`/g;
  let at = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    if (m[1] !== undefined) {
      // Links within the repository point at what this page shows instead.
      const href = /^https?:\/\//.test(m[2]) ? m[2] : m[2] === "LICENSE" ? "#code-license" : null;
      out.push(href ? el("a", { href, ...(href.startsWith("http") && { target: "_blank", rel: "noopener" }) }, inline(m[1])) : el("span", {}, inline(m[1])));
    } else if (m[3] !== undefined) {
      out.push(el("strong", {}, inline(m[3])));
    } else {
      out.push(el("code", {}, [m[4]]));
    }
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** Block Markdown: "#"/"##" headings (one level down, under the page's own), tables, paragraphs. */
function markdown(text) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block) => {
    const heading = block.match(/^(#{1,3})\s+(.*)$/);
    if (heading) return el(`h${heading[1].length + 1}`, {}, inline(heading[2]));
    const lines = block.split("\n");
    if (lines.every((l) => l.trim().startsWith("|"))) {
      const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const [head, , ...rows] = lines;
      return el("div", { class: "table" }, [el("table", {}, [
        el("thead", {}, [el("tr", {}, cells(head).map((c) => el("th", { scope: "col" }, inline(c))))]),
        el("tbody", {}, rows.map((row) => el("tr", {}, cells(row).map((c) => el("td", {}, inline(c))))))
      ])]);
    }
    return el("p", {}, inline(lines.join(" ")));
  });
}

/** A plain-text license: paragraphs as written. */
const plain = (text) => text.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => el("p", {}, [p.replace(/\n/g, " ")]));

/** @type {Array<[string, string, (text: string) => Node[]]>} */
const FILES = [
  ["data-licenses", "../../DATA-LICENSES.md", markdown],
  ["code-license", "../../LICENSE", plain]
];
for (const [id, path, draw] of FILES) {
  const target = document.getElementById(id);
  fetch(path)
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
    .then((text) => target.replaceChildren(...draw(text)))
    .catch(() => { target.textContent = `Couldn't load ${path.replace("../../", "")}.`; });
}
