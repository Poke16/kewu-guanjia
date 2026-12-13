"use strict";
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const ROOT = path.join(__dirname, "..");
function countLines(s) {
  let c = 0;
  for (let k = 0; k < s.length; k++) { if (s[k] === "\n") { c++; } }
  return c;
}
function checkWxml(src) {
  const errors = [];
  const stack = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  while (i < n) {
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      if (end < 0) { errors.push("line " + line + ": comment never closed"); break; }
      line += countLines(src.slice(i, end));
      i = end + 3;
      continue;
    }
    if (src.startsWith("{{", i)) {
      const end = src.indexOf("}}", i + 2);
      if (end < 0) { errors.push("line " + line + ": mustache never closed"); break; }
      line += countLines(src.slice(i, end));
      i = end + 2;
      continue;
    }
    if (src[i] === "<") {
      let j = i + 1;
      let q = "";
      while (j < n) {
        const c = src[j];
        if (q !== "") { if (c === q) { q = ""; } }
        else if (c === "\"" || c.charCodeAt(0) === 39) { q = c; }
        else if (c === ">") { break; }
        j++;
      }
      if (j >= n) { errors.push("line " + line + ": tag never closed"); break; }
      const raw = src.slice(i + 1, j).trim();
      const tagLine = line;
      line += countLines(src.slice(i, j));
      if (raw.charCodeAt(0) === 33) { i = j + 1; continue; }
      const closing = raw.startsWith("/");
      const selfClose = raw.endsWith("/");
      const body = closing ? raw.slice(1) : raw;
      const name = body.split(/[\s/]/)[0].toLowerCase();
      if (name === "") { errors.push("line " + tagLine + ": empty tag"); }
      else if (closing) {
        if (stack.length === 0) { errors.push("line " + tagLine + ": </" + name + "> has no matching open tag"); }
        else if (stack[stack.length - 1].name !== name) { errors.push("line " + tagLine + ": </" + name + "> does not match <" + stack[stack.length - 1].name + "> opened on line " + stack[stack.length - 1].line); }
        else { stack.pop(); }
      } else if (selfClose === false) { stack.push({ name: name, line: tagLine }); }
      i = j + 1;
      continue;
    }
    if (src[i] === "\n") { line++; }
    i++;
  }
  while (stack.length > 0) {
    const t = stack.pop();
    errors.push("line " + t.line + ": <" + t.name + "> never closed");
  }
  return errors;
}
function listWxml(dir, out) {
  const items = fs.readdirSync(dir, { withFileTypes: true });
  items.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
  for (const item of items) {
    if (item.name === "node_modules" || item.name === ".git" || item.name === "miniprogram_npm") { continue; }
    const full = path.join(dir, item.name);
    if (item.isDirectory()) { listWxml(full, out); }
    else if (item.name.endsWith(".wxml")) { out.push(full); }
  }
  return out;
}
const files = listWxml(ROOT, []);
test("wxml files are present", function () {
  assert.ok(files.length > 0, "no .wxml files found");
});
for (const file of files) {
  const rel = path.relative(ROOT, file);
  test("wxml balanced: " + rel, function () {
    const errors = checkWxml(fs.readFileSync(file, "utf8"));
    assert.deepEqual(errors, [], rel + " has unbalanced tags: " + errors.join("; "));
  });
}
test("page and adapter TDesign components are registered and native basic controls are migrated", function () {
  const pagesDir = path.join(ROOT, "pages");
  const pageFiles = fs.readdirSync(pagesDir)
    .map(function (name) { return path.join(pagesDir, name, "index.wxml"); })
    .filter(function (file) { return fs.existsSync(file); });
  assert.ok(pageFiles.length > 0, "no page WXML files found");
  const componentFiles = [path.join(ROOT, "components/td-picker/index.wxml")];

  for (const file of pageFiles.concat(componentFiles)) {
    const source = fs.readFileSync(file, "utf8");
    const configFile = file.replace(/\.wxml$/, ".json");
    const config = JSON.parse(fs.readFileSync(configFile, "utf8"));
    const registrations = config.usingComponents || {};
    const tags = source.match(/<\/?t-[\w-]+\b/g) || [];
    for (const rawTag of tags) {
      const tag = rawTag.replace(/^<\//, "").replace(/^</, "");
      const component = tag.slice(2);
      assert.equal(
        registrations[tag],
        "tdesign-miniprogram/" + component + "/" + component,
        path.relative(ROOT, file) + " must register " + tag + " from TDesign"
      );
    }
    if (file.startsWith(pagesDir) && /<\/?td-picker\b/.test(source)) {
      assert.equal(registrations["td-picker"], "../../components/td-picker/index");
      assert.ok(fs.existsSync(path.join(ROOT, "components/td-picker/index.json")));
    }
    if (file.startsWith(pagesDir)) {
      const script = fs.readFileSync(file.replace(/\.wxml$/, ".js"), "utf8");
      assert.doesNotMatch(script, /\bwx\.showToast\s*\(/, path.relative(ROOT, file) + " uses the native toast");
      if (/require\(['"].*utils\/toast['"]\)/.test(script)) {
        assert.match(source, /<t-toast\b[^>]*id="t-toast"/);
        assert.equal(registrations["t-toast"], "tdesign-miniprogram/toast/toast");
      }
    }
    assert.doesNotMatch(
      source,
      /<\/?(?:button|input|textarea|switch|picker)\b/,
      path.relative(ROOT, file) + " contains a native basic control"
    );
  }
  for (const helper of ["utils/cloud.js", "utils/export.js"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, helper), "utf8"), /\bwx\.showToast\s*\(/, helper + " uses the native toast");
  }
});
