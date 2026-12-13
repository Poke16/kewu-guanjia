const test = require("node:test");
const assert = require("node:assert/strict");
const { toHHmm } = require("../utils/time-value");

// 与 addLesson 的 HH:mm 校验保持一致，正则以 addLesson 里的实际写法为准，待核对
const STRICT = /^([01]\d|2[0-3]):[0-5]\d$/;

test("字符串 H:mm 与数组 [h, m] 都统一成 HH:mm", () => {
  assert.equal(toHHmm("09:05"), "09:05");
  assert.equal(toHHmm("9:05"), "09:05");
  assert.equal(toHHmm("17:00"), "17:00");
  assert.equal(toHHmm([9, 5]), "09:05");
  assert.equal(toHHmm([0, 0]), "00:00");
  assert.equal(toHHmm([23, 59]), "23:59");
});

test("非法或越界的值返回空串", () => {
  for (const bad of [
    "24:00",
    "09:60",
    "abc",
    "",
    null,
    undefined,
    [24, 0],
    [9, 60],
    [9],
  ]) {
    assert.equal(toHHmm(bad), "", String(bad));
  }
});

test("输出总是满足严格的 HH:mm 格式", () => {
  for (const raw of ["00:00", "23:59", "7:30", [0, 0], [23, 59]]) {
    assert.match(toHHmm(raw), STRICT);
  }
});
