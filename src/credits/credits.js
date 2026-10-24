// Shows the license files that ship with the extension, so the credits
// page and DATA-LICENSES.md can't drift apart.
const FILES = [
  ["data-licenses", "../../DATA-LICENSES.md"],
  ["code-license", "../../LICENSE"]
];
for (const [id, path] of FILES) {
  const target = document.getElementById(id);
  fetch(path)
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
    .then((text) => { target.textContent = text; })
    .catch(() => { target.textContent = `Couldn't load ${path.replace("../../", "")}.`; });
}
