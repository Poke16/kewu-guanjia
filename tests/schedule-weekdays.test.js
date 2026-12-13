const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read = (r) => fs.readFileSync(path.join(ROOT, r), "utf8");
const js = read("pages/schedule/index.js");
const wxml = read("pages/schedule/index.wxml");

// 已核实的最终取值，周日是 0 且排在最后，与 JS 的 getDay 语义一致
const EXPECTED = [
  { label: "周一", value: 1 },
  { label: "周二", value: 2 },
  { label: "周三", value: 3 },
  { label: "周四", value: 4 },
  { label: "周五", value: 5 },
  { label: "周六", value: 6 },
  { label: "周日", value: 0 },
];

// 只取 data 里的数组字面量求值，不需要 wx 和 Page
function literalAfter(src, key) {
  const m = src.match(new RegExp("\\b" + key + "\\s*:\\s*(\\[[^\\]]*\\])"));
  if (!m) return null;
  return JSON.parse(JSON.stringify(vm.runInNewContext("(" + m[1] + ")")));
}

test("weekdays 与约定的七项完全一致", () => {
  const weekdays = literalAfter(js, "weekdays");
  assert.ok(weekdays, "没找到 weekdays 的数组字面量，待核对写法");
  assert.deepEqual(weekdays, EXPECTED);
});

test("weekdays 每个元素都有数字 value 和非空 label", () => {
  const weekdays = literalAfter(js, "weekdays");
  assert.ok(weekdays, "没找到 weekdays 的数组字面量，待核对写法");
  assert.equal(weekdays.length, 7);
  for (const w of weekdays) {
    assert.ok(
      Number.isInteger(w.value) && w.value >= 0 && w.value <= 6,
      JSON.stringify(w)
    );
    assert.ok(
      typeof w.label === "string" && w.label.length > 0,
      JSON.stringify(w)
    );
  }
  assert.equal(new Set(weekdays.map((w) => w.value)).size, 7);
  assert.ok(
    weekdays.some((w) => w.value === 0),
    "缺少周日 value 0"
  );
});

test("wxml 循环用到的属性，weekdays 每个元素都有", () => {
  const i = wxml.indexOf('wx:for="{{weekdays}}"');
  assert.ok(i >= 0, "wxml 里没找到 weekdays 循环");
  const segment = wxml.slice(i, wxml.indexOf("</block>", i));
  const props = [
    ...new Set([...segment.matchAll(/\bitem\.(\w+)/g)].map((m) => m[1])),
  ];
  assert.ok(props.length > 0, "循环里没有用到 item 的属性");
  const weekdays = literalAfter(js, "weekdays");
  assert.ok(weekdays, "没找到 weekdays 的数组字面量，待核对写法");
  for (const w of weekdays) {
    for (const p of props) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(w, p),
        "元素缺少 " + p + ": " + JSON.stringify(w)
      );
    }
  }
});

test("repeatWeekdays 的初始值都在 weekdays 里", () => {
  const weekdays = literalAfter(js, "weekdays");
  const initial = literalAfter(js, "repeatWeekdays");
  assert.ok(weekdays, "没找到 weekdays 的数组字面量，待核对写法");
  assert.ok(initial, "没找到 repeatWeekdays 的初始数组，待核对是否在 data 里初始化");
  const values = weekdays.map((w) => w.value);
  for (const v of initial) {
    assert.ok(values.includes(v), "初始值 " + v + " 不在 weekdays 里");
  }
});
