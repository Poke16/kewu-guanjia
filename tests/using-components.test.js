const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  isFileExact,
  walk,
  readJson,
  clearCache,
  rel,
} = require("./helpers/fs-exact");

const ROOT = path.resolve(__dirname, "..");
// 项目里的组件标签前缀，待核对是否还有别的前缀
const TAG_PREFIXES = ["t-", "td-"];
const REQUIRED_EXTS = [".js", ".json", ".wxml"];

// 注册值可能的真实位置。npm 组件从该 json 所在目录逐级向上找 miniprogram_npm，规则待核对官方说明
function candidateBases(root, jsonFile, value) {
  if (value.startsWith("plugin://")) return null;
  if (value.startsWith("/")) return [path.join(root, value.slice(1))];
  if (value.startsWith("./") || value.startsWith("../")) {
    return [path.resolve(path.dirname(jsonFile), value)];
  }
  const bases = [];
  let dir = path.dirname(jsonFile);
  for (;;) {
    bases.push(path.join(dir, "miniprogram_npm", value));
    if (dir === root || !dir.startsWith(root)) break;
    dir = path.dirname(dir);
  }
  return bases;
}

function checkComponent(root, jsonFile, name, value, problems) {
  const bases = candidateBases(root, jsonFile, value);
  if (!bases) return;
  const where = rel(root, jsonFile) + " 的 " + name;
  let lastReasons = [];
  for (const base of bases) {
    const results = REQUIRED_EXTS.map((ext) => ({
      ext,
      ...isFileExact(root, base + ext),
    }));
    const bad = results.filter((r) => !r.ok);
    if (bad.length === 0) {
      const comp = readJson(base + ".json");
      if (!comp.ok) {
        problems.push(where + ": 组件 json 解析失败 " + comp.error);
      } else if (comp.value.component !== true) {
        problems.push(
          where + ": " + rel(root, base) + '.json 缺少 "component": true'
        );
      }
      return;
    }
    lastReasons = bad.map((r) => r.ext + " " + r.reason);
  }
  problems.push(where + " 指向 " + value + ": " + lastReasons.join("；"));
}

function usedTags(wxmlText) {
  const clean = wxmlText.replace(/<!--[\s\S]*?-->/g, "");
  const set = new Set();
  const re = /<([a-z][a-z0-9]*(?:-[a-z0-9]+)+)(?=[\s/>])/g;
  let m;
  while ((m = re.exec(clean))) {
    if (TAG_PREFIXES.some((p) => m[1].startsWith(p))) set.add(m[1]);
  }
  return [...set];
}

function collectProblems(root) {
  clearCache();
  const problems = [];
  const appJson = path.join(root, "app.json");
  const files = [];
  if (fs.existsSync(appJson)) files.push(appJson);
  for (const d of ["pages", "components"]) {
    files.push(...walk(path.join(root, d), (f) => f.endsWith(".json")));
  }

  let globalSet = {};
  if (fs.existsSync(appJson)) {
    const app = readJson(appJson);
    if (app.ok) globalSet = app.value.usingComponents || {};
  }

  for (const file of files) {
    const parsed = readJson(file);
    if (!parsed.ok) {
      problems.push(rel(root, file) + ": JSON 解析失败 " + parsed.error);
      continue;
    }
    const own = parsed.value.usingComponents || {};
    for (const [name, value] of Object.entries(own)) {
      if (typeof value === "string") {
        checkComponent(root, file, name, value, problems);
      }
    }
    if (file === appJson) continue;
    const wxml = file.replace(/\.json$/, ".wxml");
    if (!fs.existsSync(wxml)) continue;
    const effective = { ...globalSet, ...own };
    for (const tag of usedTags(fs.readFileSync(wxml, "utf8"))) {
      if (!(tag in effective)) {
        problems.push(
          rel(root, wxml) +
            " 用了 <" +
            tag +
            ">，但 " +
            rel(root, file) +
            " 和 app.json 都没有注册"
        );
      }
    }
  }
  return [...new Set(problems)];
}

function withTree(files, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "uctest-"));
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

const COMP = '{"component": true}';
const FIXTURE = {
  "app.json":
    '{"usingComponents": {"t-toast": "tdesign-miniprogram/toast/toast"}}',
  "miniprogram_npm/tdesign-miniprogram/toast/toast.js": "",
  "miniprogram_npm/tdesign-miniprogram/toast/toast.json": COMP,
  "miniprogram_npm/tdesign-miniprogram/toast/toast.wxml": "",
  "components/td-picker/index.js": "",
  "components/td-picker/index.json": COMP,
  "components/td-picker/index.wxml": "",
  "components/nocomp/index.js": "",
  "components/nocomp/index.json": "{}",
  "components/nocomp/index.wxml": "",
  "pages/ok/index.json":
    '{"usingComponents": {"td-picker": "../../components/td-picker/index"}}',
  "pages/ok/index.wxml": "<td-picker /><t-toast />",
  "pages/badcase/index.json":
    '{"usingComponents": {"td-picker": "../../components/Td-picker/index"}}',
  "pages/badcase/index.wxml": "<td-picker />",
  "pages/untagged/index.json": "{}",
  "pages/untagged/index.wxml": "<t-cell />",
  "pages/nocomp/index.json":
    '{"usingComponents": {"x-y": "../../components/nocomp/index"}}',
  "pages/gone/index.json":
    '{"usingComponents": {"x-z": "../../components/gone/index"}}',
};

test("自检: 能发现路径大小写不一致", () => {
  withTree(FIXTURE, (root) => {
    const problems = collectProblems(root);
    assert.ok(
      problems.some((p) => p.includes("pages/badcase") && p.includes("大小写")),
      problems.join("\n")
    );
  });
});

test("自检: 能发现用了标签但没注册", () => {
  withTree(FIXTURE, (root) => {
    const problems = collectProblems(root);
    assert.ok(
      problems.some(
        (p) => p.includes("pages/untagged") && p.includes("<t-cell>")
      ),
      problems.join("\n")
    );
  });
});

test("自检: 能发现组件 json 缺 component:true 与路径不存在", () => {
  withTree(FIXTURE, (root) => {
    const problems = collectProblems(root);
    assert.ok(
      problems.some(
        (p) => p.includes("pages/nocomp") && p.includes('"component": true')
      ),
      problems.join("\n")
    );
    assert.ok(
      problems.some((p) => p.includes("pages/gone") && p.includes("不存在")),
      problems.join("\n")
    );
  });
});

test("自检: 正确的页面不会被误报，npm 组件路径能解析", () => {
  withTree(FIXTURE, (root) => {
    const problems = collectProblems(root);
    assert.ok(
      !problems.some((p) => p.includes("pages/ok")),
      problems.join("\n")
    );
    assert.ok(
      !problems.some((p) => p.includes("t-toast") && p.includes("app.json")),
      problems.join("\n")
    );
  });
});

test("app.json、pages、components 的组件注册路径都存在，大小写一致，标签都已注册", () => {
  assert.ok(
    fs.existsSync(path.join(ROOT, "app.json")),
    "没找到 app.json，请检查 ROOT"
  );
  assert.deepEqual(collectProblems(ROOT), []);
});
