// Builds the website (site/) into dist/site/, ready to upload to any static
// host (site/.htaccess sets its security and caching headers on Apache). Fills in the four values from site/site.json, adds the icons, and
// checks that every local link and image exists, that nothing loads from
// another site, and that no placeholder is left.
//
// Usage: npm run build-site               a preview build (missing values get stand-ins)
//        npm run build-site -- --release  refuses to build until site.json is complete
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";

const OUT = join("dist", "site");
const release = process.argv.includes("--release");
const config = JSON.parse(readFileSync("site/site.json", "utf8"));

const problems = [];
// [what a valid value looks like, what it should be, the stand-in for previews]
const RULES = {
  siteUrl: [/^https:\/\/[^/\s]+(\/[^\s]*[^/\s])?$/, "an https:// address without a trailing slash", ""],
  storeUrl: [/^https:\/\/chromewebstore\.google\.com\/detail\/\S+$/, "the listing's https://chromewebstore.google.com/detail/… address", "#add-to-chrome"],
  tipUrl: [/^https:\/\/buy\.stripe\.com\/\S+$/, "the Stripe payment link's https://buy.stripe.com/… address", "#leave-a-tip"],
  contactEmail: [/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i, "an email address", "support@example.invalid"]
};
const values = {};
for (const [key, [valid, should, standIn]] of Object.entries(RULES)) {
  const value = (config[key] || "").trim();
  if (valid.test(value)) {
    values[key] = value;
    continue;
  }
  const message = `site/site.json: ${key} ${value ? `is "${value}"; it should be` : "is empty; set it to"} ${should}`;
  if (release) problems.push(message);
  else console.warn(`${message} (using a stand-in for this preview)`);
  values[key] = standIn;
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "img"), { recursive: true });
const fill = (text) => text.replaceAll("{{SITE_URL}}", values.siteUrl).replaceAll("{{STORE_URL}}", values.storeUrl).replaceAll("{{TIP_URL}}", values.tipUrl).replaceAll("{{CONTACT_EMAIL}}", values.contactEmail);
for (const name of readdirSync("site")) {
  if (name === "site.json" || name === "img") continue;
  const from = join("site", name);
  if (name.endsWith(".html") || name.endsWith(".css")) writeFileSync(join(OUT, name), fill(readFileSync(from, "utf8")));
  else cpSync(from, join(OUT, name), { recursive: true });
}
cpSync(join("site", "img"), join(OUT, "img"), { recursive: true });
cpSync(join("icons", "icon-32.png"), join(OUT, "img", "icon-32.png"));
cpSync(join("icons", "icon-128.png"), join(OUT, "img", "icon-128.png"));

// ---------- checks ----------

// The footer credits the designer at skrabek.com.
const allowedExternal = [values.storeUrl, values.tipUrl, values.siteUrl, "https://skrabek.com"].filter((u) => u.startsWith("https://"));
for (const name of readdirSync(OUT).filter((n) => n.endsWith(".html") || n.endsWith(".css"))) {
  const text = readFileSync(join(OUT, name), "utf8");
  if (text.includes("{{")) problems.push(`${name}: a {{placeholder}} wasn't filled in`);
  const refs = [...text.matchAll(/(?:href|src|content)="([^"]+)"/g), ...text.matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (ref.startsWith("data:") || ref.startsWith("mailto:") || ref.startsWith("#")) continue;
    if (/^[a-z]+:/i.test(ref)) {
      if (!allowedExternal.some((u) => ref.startsWith(u))) problems.push(`${name}: links or loads from another site: ${ref}`);
      continue;
    }
    if (!/[./]/.test(ref) || /\s/.test(ref)) continue; // meta content that isn't a path
    const path = posix.normalize(ref.split(/[?#]/)[0] || "index.html").replace(/^\.\/?$/, "index.html").replace(/\/$/, "/index.html").replace(/^\//, "");
    if (!existsSync(join(OUT, path))) problems.push(`${name}: ${ref} doesn't exist in the site`);
  }
  for (const m of text.matchAll(/href="#([^"]+)"/g)) if (!text.includes(`id="${m[1]}"`) && !["add-to-chrome", "leave-a-tip"].includes(m[1])) problems.push(`${name}: no element with id "${m[1]}" for ${m[0]}`);
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
const files = readdirSync(OUT, { recursive: true }).filter((f) => !f.endsWith("img"));
console.log(`${OUT}: ${files.length} files${release ? "" : " (preview: fill in site/site.json, then build with --release)"}`);
