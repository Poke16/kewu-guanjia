const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { isFileExact, walk, clearCache, rel } = require("./helpers/fs-exact");

const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = ["pages", "utils", "components"];
const ROOT_FILES = ["app.js"];

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

function extractRelativeRequires(src) {
  const re = /\brequire\(\s*(["'])(\.{1,2}\/[^"']*)\1\s*\)/g;
  const clean = stripComments(src);
  const out = [];
  let m;
  while ((m = re.exec(clean))) out.push(m[2]);
  return out;
}

function collectFiles(root) {
  const files = SCAN_DIRS.flatMap((d) =>
    walk(path.join(root, d), (f) => f.endsWith(".js"))
  );
  for (const f of ROOT_FILES) {
    const p = path.join(root, f);
    if (fs.existsSync(p)) files.push(p);
  }
  return files;
}

// 只认原样路径或补 .js，不认目录下的 index.js，待核对
function findMissing(root, files) {
  clearCache();
  const missing = [];
  for (const file of files) {
    const specs = extractRelativeRequires(fs.readFileSync(file, "utf8"));
    for (const spec of specs) {
      const base = path.resolve(path.dirname(file), spec);
      const results = [isFileExact(root, base), isFileExact(root, base + ".js")];
      if (results.some((r) => r.ok)) continue;
      const bad =
        results.find((r) => r.reason.includes("大小写")) ||
        results[results.length - 1];
      missing.push(rel(root, file) + " 引用 " + spec + ": " + bad.reason);
    }
  }
  return missing;
}

function withTree(files, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "reqtest-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      const full = path.join(root, name);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }
    return fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("提取器自检", () => {
  const found = extractRelativeRequires(
    'const t = require("../../theme.json");\n// const x = require("./gone");\nconst y = require("pkg");'
  );
  assert.deepEqual(found, ["../../theme.json"]);
});

test("自检: 引用不存在的文件会被发现", () => {
  withTree({ "pages/a/index.js": 'require("../../theme.json");' }, (root) => {
    const missing = findMissing(root, collectFiles(root));
    assert.equal(missing.length, 1);
    assert.ok(missing[0].includes("theme.json"));
  });
});

test("自检: 大小写不一致会被发现，与系统是否区分大小写无关", () => {
  withTree(
    { "utils/Store.js": "", "pages/a/index.js": 'require("../../utils/store");' },
    (root) => {
      const missing = findMissing(root, collectFiles(root));
      assert.equal(missing.length, 1);
      assert.ok(missing[0].includes("大小写"), missing[0]);
    }
  );
});

test("自检: 带与不带 .js 后缀的正确写法都通过", () => {
  withTree(
    {
      "utils/store.js": "",
      "pages/a/index.js":
        'require("../../utils/store.js");\nrequire("../../utils/store");',
    },
    (root) => {
      assert.deepEqual(findMissing(root, collectFiles(root)), []);
    }
  );
});

test("pages、utils、components 与 app.js 里的相对 require 都指向存在的文件，且大小写一致", () => {
  const files = collectFiles(ROOT);
  assert.ok(files.length > 0, "没扫到任何 JS 文件，请检查 ROOT 是否是小程序根目录");
  assert.deepEqual(findMissing(ROOT, files), []);
});
