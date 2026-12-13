const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_SKIP = new Set(["node_modules", "miniprogram_npm", ".git"]);
const dirCache = new Map();

function clearCache() {
  dirCache.clear();
}

function listDir(dir) {
  if (!dirCache.has(dir)) {
    let names = null;
    try {
      names = fs.readdirSync(dir);
    } catch (e) {
      names = null;
    }
    dirCache.set(dir, names);
  }
  return dirCache.get(dir);
}

// 从 root 起逐段用 readdirSync 比对名字，严格区分大小写，与系统是否区分大小写无关
function isFileExact(root, absPath) {
  const relPath = path.relative(root, absPath);
  if (!relPath || relPath.startsWith("..") || path.isAbsolute(relPath)) {
    return { ok: false, reason: "路径超出仓库根目录: " + absPath };
  }
  let cur = root;
  for (const seg of relPath.split(path.sep).filter(Boolean)) {
    const names = listDir(cur);
    if (!names) {
      return { ok: false, reason: "目录不存在: " + path.relative(root, cur) };
    }
    if (!names.includes(seg)) {
      const near = names.find((n) => n.toLowerCase() === seg.toLowerCase());
      return {
        ok: false,
        reason: near
          ? "大小写不一致: 写的是 " + seg + "，磁盘上是 " + near
          : "不存在: " + path.relative(root, path.join(cur, seg)),
      };
    }
    cur = path.join(cur, seg);
  }
  try {
    if (!fs.statSync(cur).isFile()) {
      return { ok: false, reason: "不是文件: " + relPath };
    }
  } catch (e) {
    return { ok: false, reason: "无法读取: " + relPath };
  }
  return { ok: true, reason: "" };
}

function walk(dir, accept, skipDirs = DEFAULT_SKIP, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) walk(full, accept, skipDirs, out);
    } else if (accept(full)) {
      out.push(full);
    }
  }
  return out;
}

function readJson(file) {
  try {
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function rel(root, file) {
  return path.relative(root, file).split(path.sep).join("/");
}

module.exports = { isFileExact, walk, readJson, clearCache, rel, DEFAULT_SKIP };
