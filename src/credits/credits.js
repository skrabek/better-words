// Shows the license files that ship with the extension, so the credits
// page and DATA-LICENSES.md can't drift apart.
const FILES = [
  ["data-licenses", "../../DATA-LICENSES.md"],
  ["code-license", "../../LICENSE"],
  ["transformers-license", "../../lm/runtime/LICENSE-transformers.txt"],
  ["onnxruntime-license", "../../lm/runtime/LICENSE-onnxruntime.txt"]
];
for (const [id, path] of FILES) {
  const target = document.getElementById(id);
  fetch(path)
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
    .then((text) => { target.textContent = text; })
    .catch(() => { target.textContent = `Couldn't load ${path.replace("../../", "")}.`; });
}
