const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { walk, rel } = require("./helpers/fs-exact");

const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = ["pages", "components"];
// 已核对 t-tag 没有 content 属性，所以只守 t-check-tag
const GUARDED_TAGS = ["t-check-tag"];
const KNOWN_USERS = [
  "pages/student-edit/index.wxml",
  "pages/templates/index.wxml",
  "pages/records/index.wxml",
];

// 取出指定组件的开标签和标签体，属性值的引号里允许出现 >
function extractTags(src, name) {
  const results = [];
  const re = new RegExp("<" + name + "(?=[\\s/>])", "g");
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    let quote = null;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
    }
    const open = src.slice(m.index, i + 1);
    let body = "";
    if (!open.endsWith("/>")) {
      const end = src.indexOf("</" + name + ">", i + 1);
      body = end === -1 ? null : src.slice(i + 1, end);
    }
    results.push({ open, body });
  }
  return results;
}

// 返回 content 属性值，没传返回 null
function getContentAttr(openTag) {
  const m = openTag.match(/\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/);
  if (!m) return null;
  return m[1] !== undefined ? m[1] : m[2];
}

// 方案 B: content 必须非空，插槽必须为空。通过返回 null，不通过返回原因
function validateTag(tag) {
  const content = getContentAttr(tag.open);
  if (content === null) return "缺少 content 属性";
  if (content.trim() === "") return "content 不能为空，文字要通过 content 传入";
  if (tag.body === null) return "没有找到闭合标签";
  if (tag.body.trim() !== "") return "content 与插槽文字同时存在，文字会渲染两次";
  return null;
}

// 修复前的三处原文，必须被判为不通过
const OLD_LINES = [
  '<t-check-tag wx:for="{{tagOptions}}" wx:key="*this" value="{{item}}" checked="{{selectedTags.indexOf(item) !== -1}}" bind:tap="toggleTag" data-tag="{{item}}">{{item}}</t-check-tag>',
  '<t-check-tag wx:for="{{categories}}" wx:key="*this" checked="{{activeCategory === item}}" bind:tap="chooseCategory" data-category="{{item}}">{{item}}</t-check-tag>',
  '<t-check-tag wx:for="{{sentenceGroups}}" wx:key="group" checked="{{sentenceGroupIndex === index}}" bind:tap="chooseSentenceGroup" data-index="{{index}}">{{item.group}}</t-check-tag>',
];

// 修复后的三处，必须被判为通过
const NEW_LINES = [
  '<t-check-tag wx:for="{{tagOptions}}" wx:key="*this" value="{{item}}" checked="{{selectedTags.indexOf(item) !== -1}}" content="{{item}}" bind:tap="toggleTag" data-tag="{{item}}"></t-check-tag>',
  '<t-check-tag wx:for="{{categories}}" wx:key="*this" checked="{{activeCategory === item}}" content="{{item}}" bind:tap="chooseCategory" data-category="{{item}}"></t-check-tag>',
  '<t-check-tag wx:for="{{sentenceGroups}}" wx:key="group" checked="{{sentenceGroupIndex === index}}" content="{{item.group}}" bind:tap="chooseSentenceGroup" data-index="{{index}}"></t-check-tag>',
];

test("自检: 修复前的三处原文会被拦下", () => {
  for (const line of OLD_LINES) {
    const tags = extractTags(line, "t-check-tag");
    assert.equal(tags.length, 1, line);
    assert.equal(validateTag(tags[0]), "缺少 content 属性", line);
  }
});

test("自检: 修复后的三处通过", () => {
  for (const line of NEW_LINES) {
    const tags = extractTags(line, "t-check-tag");
    assert.equal(tags.length, 1, line);
    assert.equal(validateTag(tags[0]), null, line);
  }
});

test("自检: 空 content 与重复文字会被拦下", () => {
  const empty = extractTags('<t-check-tag content="">x</t-check-tag>', "t-check-tag")[0];
  assert.ok(validateTag(empty).includes("不能为空"));
  const twice = extractTags(
    '<t-check-tag content="{{item}}">{{item}}</t-check-tag>',
    "t-check-tag"
  )[0];
  assert.ok(validateTag(twice).includes("渲染两次"));
});

const files = SCAN_DIRS.flatMap((d) =>
  walk(path.join(ROOT, d), (f) => f.endsWith(".wxml"))
);

test("已知三处用法都被扫描到", () => {
  for (const r of KNOWN_USERS) {
    const full = path.join(ROOT, r);
    assert.ok(files.includes(full), "没扫到 " + r);
    const src = fs.readFileSync(full, "utf8");
    assert.ok(
      extractTags(src, "t-check-tag").length >= 1,
      r + " 里没找到 t-check-tag"
    );
  }
});

for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  for (const name of GUARDED_TAGS) {
    const tags = extractTags(src, name);
    if (!tags.length) continue;
    test(rel(ROOT, file) + " 的 " + name + " 都按方案 B 传了 content", () => {
      const problems = [];
      for (const tag of tags) {
        const why = validateTag(tag);
        if (why) problems.push(why + ": " + tag.open);
      }
      assert.deepEqual(problems, []);
    });
  }
}
