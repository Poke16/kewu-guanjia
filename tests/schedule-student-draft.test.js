const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  openDraft,
  toggleDraft,
  confirmDraft,
} = require("../utils/student-draft");

const ROOT = path.resolve(__dirname, "..");
const read = (r) => fs.readFileSync(path.join(ROOT, r), "utf8");
const sorted = (list) => [...list].sort();

test("打开面板改选后取消不生效", () => {
  const selected = ["a"];
  let draft = openDraft(selected);
  assert.notEqual(draft, selected, "临时选中态必须是副本");
  draft = toggleDraft(draft, "b");
  draft = toggleDraft(draft, "a");
  assert.deepEqual(sorted(draft), ["b"]);
  // 取消就是丢弃 draft，已选保持不变
  assert.deepEqual(selected, ["a"]);
});

test("点确定才生效，结果是副本", () => {
  const selected = ["a"];
  const draft = toggleDraft(openDraft(selected), "b");
  assert.deepEqual(selected, ["a"]);
  const result = confirmDraft(draft);
  assert.ok(Array.isArray(result));
  assert.deepEqual(sorted(result), ["a", "b"]);
  assert.notEqual(result, draft);
});

test("空选拦截，confirmDraft 对空或非数组返回 null", () => {
  const draft = toggleDraft(openDraft(["a"]), "a");
  assert.deepEqual(draft, []);
  assert.equal(confirmDraft(draft), null);
  assert.equal(confirmDraft([]), null);
  assert.equal(confirmDraft(undefined), null);
  assert.equal(confirmDraft(null), null);
  assert.equal(confirmDraft("a"), null);
  assert.equal(confirmDraft({}), null);
});

test("同一个学生点两次回到原状，且不修改传入的数组", () => {
  const original = ["a"];
  const once = toggleDraft(original, "b");
  assert.deepEqual(original, ["a"]);
  assert.deepEqual(sorted(toggleDraft(once, "b")), ["a"]);
});

test("排课页确实接入了面板逻辑，空选仍有提示", () => {
  const js = read("pages/schedule/index.js");
  const wxml = read("pages/schedule/index.wxml");
  assert.match(
    js,
    /require\(\s*["']\.\.\/\.\.\/utils\/student-draft(\.js)?["']\s*\)/,
    "index.js 没有引入 student-draft"
  );
  for (const name of [
    "openStudentPanel",
    "cancelStudentPanel",
    "toggleDraftStudent",
    "confirmStudentPanel",
  ]) {
    assert.match(
      js,
    new RegExp("\\b" + name + "\\s*\\([^)]*\\)\\s*\\{"),
      "index.js 缺少方法 " + name
    );
  }
  const start = js.search(/\bconfirmStudentPanel\s*(\(|:)/);
  const body = js.slice(start, start + 1500);
  assert.ok(body.includes("confirmDraft("), "确定方法没有走 confirmDraft");
  assert.ok(js.includes("至少选一个学生"), "空选的提示文案不见了");

  assert.match(wxml, /bind:?tap="openStudentPanel"/, "wxml 没有打开面板的按钮");
  assert.ok(wxml.includes("confirmStudentPanel"), "wxml 没有确定按钮");
  assert.ok(
    wxml.includes("draftSelectedStudentIds.indexOf(item.id)"),
    "面板里的 chip 没有用临时选中态"
  );
});

test("面板样式已追加，限制最大高度并可滚动", () => {
  const wxss = read("pages/schedule/index.wxss");
  assert.match(
    wxss,
    /\.student-panel\s*\{[^}]*max-height:\s*82vh[^}]*overflow-y:\s*auto/,
    "没找到 .student-panel 的 max-height 与 overflow-y 规则"
  );
});
