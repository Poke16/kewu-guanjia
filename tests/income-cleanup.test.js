const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { walk, readJson, rel } = require("./helpers/fs-exact");

const ROOT = path.resolve(__dirname, "..");
const SELF = __filename;
const INCOME = path.join(ROOT, "pages", "income");

// 这些标识只出现在趋势日历里，全仓搜不到才算删干净。
// monthIncomeCalendar 已确认只剩收入页用，定义与导出都已删除，对应测试也已删除。
const GLOBAL_IDS = [
  "showTrendCalendar",
  "toggleTrendCalendar",
  "buildCalendarCells",
  "onCalendarPanelChange",
  "onCalendarChange",
  "makeCalendarFormat",
  "monthIncomeCalendar",
];

// 这些名字太通用，只在收入页目录里查。
// 收入页一共删了 10 个 data 字段：9 个在这里，showTrendCalendar 在全仓名单里；dateToTimestamp 与 calendar-detail 是同批删掉的函数名与样式名。
const INCOME_ONLY_IDS = [
  "calendarValue",
  "calendarMonth",
  "calendarMonthLabel",
  "calendarMaxDate",
  "calendarMinDate",
  "calendarFormat",
  "calendarAmounts",
  "selectedDate",
  "selectedDateAmount",
  "dateToTimestamp",
  "calendar-detail",
];

// 含 .md，因为 SPEC 与 README 里的相关描述也已删除
const EXTS = [".js", ".wxml", ".wxss", ".json", ".md"];
const accept = (f) => EXTS.some((e) => f.endsWith(e)) && f !== SELF;

function findHits(files, ids) {
  const hits = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const id of ids) {
        if (new RegExp("\\b" + id + "\\b").test(line)) {
          hits.push(rel(ROOT, file) + ":" + (i + 1) + " " + id);
        }
      }
    });
  }
  return hits;
}

const read = (r) => fs.readFileSync(path.join(ROOT, r), "utf8");

test("全仓搜不到已删除的趋势日历标识", () => {
  assert.deepEqual(findHits(walk(ROOT, accept), GLOBAL_IDS), []);
});

test("收入页目录里搜不到只供日历用的通用名字", () => {
  assert.deepEqual(findHits(walk(INCOME, accept), INCOME_ONLY_IDS), []);
});

test("收入页不再注册也不再使用 t-calendar", () => {
  const wxml = read("pages/income/index.wxml");
  assert.ok(!wxml.includes("<t-calendar"), "展开后的 t-calendar 区块还在");
  const json = readJson(path.join(INCOME, "index.json"));
  assert.ok(json.ok, "index.json 解析失败: " + json.error);
  const registered = Object.keys(json.value.usingComponents || {});
  assert.ok(!registered.includes("t-calendar"), "index.json 还在注册 t-calendar");
});

test("月度对账单的展开 showStatement 没被误删", () => {
  assert.ok(
    read("pages/income/index.js").includes("showStatement"),
    "index.js 里没有 showStatement"
  );
  assert.ok(
    read("pages/income/index.wxml").includes("showStatement"),
    "index.wxml 里没有 showStatement"
  );
});

// 收入页趋势高度的实际写法：maxTrend 取金额最大值（至少为 1），
// 每根柱子高度为 amount / maxTrend * 150，下限 8
test("趋势高度在全 0 时仍为 8", () => {
  const src = read("pages/income/index.js");
  assert.match(
    src,
    /const maxTrend = Math\.max\(1, \.\.\.trend\.map\(\(item\) => item\.amount\)\)/,
    "maxTrend 的取法变了，期望取金额最大值且至少为 1"
  );
  assert.match(
    src,
    /item\.height = Math\.max\(8, item\.amount \/ maxTrend \* 150\)/,
    "趋势柱子高度的公式变了，期望 amount / maxTrend * 150 且下限 8"
  );
  const calcMax = (amounts) => Math.max(1, ...amounts);
  const heightOf = (amount, maxTrend) => Math.max(8, amount / maxTrend * 150);
  assert.equal(calcMax([0, 0, 0, 0]), 1);
  assert.equal(heightOf(0, calcMax([0, 0, 0, 0])), 8);
  assert.equal(calcMax([0, 50, 100]), 100);
  assert.equal(heightOf(100, calcMax([0, 50, 100])), 150);
  assert.equal(heightOf(1, calcMax([1, 1000])), 8);
});
