// Run with: node tests/engine.test.js
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const E = require("../engine.js");

const std = E.loadStandards(fs.readFileSync(path.join(__dirname, "..", "data", "standards.csv"), "utf8"));
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { console.error("FAIL:", name, "\n ", e.message); process.exitCode = 1; }
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.006, `${msg || ""} expected ${b}, got ${a}`);
const M = (course, event) => ({ gender: "M", course, event });
const W = (course, event) => ({ gender: "W", course, event });

test("CSV loads 68 rows and 9 levels", () => {
  assert.strictEqual(std.rows.size, 68);
  assert.strictEqual(std.levels.length, 9);
  assert.strictEqual(std.levels[3], "Futures 18U");
});

test("parseTime / formatTime", () => {
  near(E.parseTime("1:45.32"), 105.32);
  near(E.parseTime("22.1"), 22.1);
  near(E.parseTime("16:05.49"), 965.49);
  assert.strictEqual(E.parseTime("abc"), null);
  assert.strictEqual(E.formatTime(105.32), "1:45.32");
  assert.strictEqual(E.formatTime(59.999), "1:00.00");
  assert.strictEqual(E.formatTime(9.05), "9.05");
});

test("a time exactly on a cut converts to the same cut everywhere", () => {
  // M SCY 50 Free Futures = 21.29 -> W LCM 100 Back Futures = 1:06.62
  near(E.convert(std, M("SCY", "50 Free"), W("LCM", "100 Back"), 21.29), 66.62);
  near(E.convert(std, M("SCY", "50 Free"), M("LCM", "400 Free"), 21.29), 250.15);
});

test("halfway between two cuts lands halfway between the same cuts", () => {
  // M SCY 50 Free: Sectionals 22.19, Futures 21.29 -> midpoint 21.74
  // M SCY 100 Free: Sectionals 48.19, Futures 46.39 -> midpoint 47.29
  near(E.convert(std, M("SCY", "50 Free"), M("SCY", "100 Free"), 21.74), 47.29);
});

test("same event and course round-trips", () => {
  for (const t of [30, 26.29, 24.0, 20.0, 18.0, 17.5]) near(E.convert(std, M("SCY", "50 Free"), M("SCY", "50 Free"), t), t);
});

test("faster than the top cut extends with the top gap", () => {
  // M SCY 50 Free: Nationals 19.39, Top 10 18.60 (gap 0.79). 18.21 = one half gap past.
  // M SCY 100 Free: Nationals 42.49, Top 10 40.93 (gap 1.56) -> 40.93 - 0.78 = 40.15
  near(E.convert(std, M("SCY", "50 Free"), M("SCY", "100 Free"), 18.205), 40.15);
});

test("slower than the bottom cut extends with the bottom gap", () => {
  // M SCY 50 Free: AG 26.29, SZ 23.19 (gap 3.10). 27.84 = half a gap slower.
  // M SCY 100 Free: AG 57.59, SZ 50.99 (gap 6.60) -> 57.59 + 3.30 = 1:00.89
  near(E.convert(std, M("SCY", "50 Free"), M("SCY", "100 Free"), 27.84), 60.89);
});

test("best cut reports the highest cut made and margin", () => {
  const c = E.bestCut(std, "M", "SCY", "50 Free", 21.21);
  assert.strictEqual(c.name, "Futures 18U");
  assert.strictEqual(E.describeCut(c), "0.08 under Futures 18U");
  assert.strictEqual(E.describeCut(E.bestCut(std, "M", "SCY", "50 Free", 21.29)), "0.00 under Futures 18U");
  assert.strictEqual(E.describeCut(E.bestCut(std, "M", "SCY", "50 Free", 27.0)), "0.71 over Age Group 15-18");
  assert.strictEqual(E.bestCut(std, "M", "SCY", "50 Free", 18.0).name, "Top 10 U.S.");
});

test("blank cells are skipped", () => {
  const csv = "gender,course,event,A,B,C\nM,SCY,50 Free,30.00,,20.00\nM,SCY,100 Free,1:00.00,55.00,50.00\n";
  const s = E.loadStandards(csv);
  // 25.00 is halfway A->C, i.e. position 1 (= B) -> 55.00
  near(E.convert(s, M("SCY", "50 Free"), M("SCY", "100 Free"), 25), 55);
  near(E.convert(s, M("SCY", "100 Free"), M("SCY", "50 Free"), 55), 25);
  assert.strictEqual(E.bestCut(s, "M", "SCY", "50 Free", 25).name, "A");
});

test("event names map across courses", () => {
  assert.strictEqual(E.eventInCourse("500 Free", "SCY", "LCM"), "400 Free");
  assert.strictEqual(E.eventInCourse("1500 Free", "LCM", "SCY"), "1650 Free");
  assert.strictEqual(E.eventInCourse("400 IM", "SCY", "LCM"), "400 IM");
});

test("SwimCloud paste parsing", () => {
  const paste = `Event	Time	Meet	Date
50 Y Free	21.45	Winter Invite	Dec 6, 2025
100 Y Free	47.10	Winter Invite	Dec 6, 2025
200 L Back	2:11.30	Summer Champs	Jul 30, 2025
400 Y IM	4:05.12r	Fall Classic	Nov 1, 2025
200 Y Free Relay	1:30.00	Winter Invite	Dec 6, 2025
100 S Fly	58.00	Euro Meet	Aug 1, 2025
1650 Free 16:20.11 x`;
  const { swims, skipped } = E.parseSwimCloud(paste, "SCY");
  const got = swims.map((s) => `${s.course} ${s.event} ${E.formatTime(s.seconds)}`);
  assert.deepStrictEqual(got, [
    "SCY 50 Free 21.45", "SCY 100 Free 47.10", "LCM 200 Back 2:11.30", "SCY 400 IM 4:05.12", "SCY 1650 Free 16:20.11",
  ]);
  assert.strictEqual(skipped.length, 1);
});

test("SwimCloud long-form names", () => {
  const { swims } = E.parseSwimCloud("100 Yard Butterfly 52.31\n200 LCM Individual Medley 2:15.00\n50 Breaststroke 29.10", "LCM");
  const got = swims.map((s) => `${s.course} ${s.event} ${E.formatTime(s.seconds)}`);
  assert.deepStrictEqual(got, ["SCY 100 Fly 52.31", "LCM 200 IM 2:15.00", "LCM 50 Breast 29.10"]);
});

test("real SwimCloud profile paste", () => {
  const paste = [
    "25 Free SCY\t9.75\t\tSunnyside Sprint Meet\tMar 29, 2025\t",
    "50 Free SCY\t20.25\tU\tPost 3C2A Time Trials\tMay 4, 2026\t",
    "50 Free LCM\t24.10\tFTR-18U\tSpeedo Sectionals - La Jolla\tJul 20, 2025\t",
    "200 Free SCY\t1:48.80\tR\tCA/NV Speedo Sectional Championship\tDec 14, 2023\t",
    "400 Free LCM\t4:27.64\tFRESNO\tSpeedo Sectionals - Carlsbad\tMar 1, 2024\t",
    "500 Free SCY\t4:51.33\t\tCC FDST Fresno Dolphins Prelim Finals\tJan 20, 2024\t",
    "100 Back LCM\t1:07.04\tFRESNO\tCC CLOV Mike Snyder Memorial\tMay 28, 2023\t",
    "50 Breast SCY\t32.38\tX\tCA TRA Invite\tSep 24, 2023\t",
    "100 IM SCY\t56.49\t\tKern County Championship Meet\tJul 13, 2024\t",
    "400 IM SCY\t4:29.16\t\tWSC#3 (AHC/Cuesta/BC/LA Pierce/SBCC)\tMar 27, 2026",
  ].join("\n");
  const { swims, skipped } = E.parseSwimCloud(paste);
  const got = swims.map((s) => `${s.course} ${s.event} ${E.formatTime(s.seconds)}`);
  assert.deepStrictEqual(got, [
    "SCY 50 Free 20.25", "LCM 50 Free 24.10", "SCY 200 Free 1:48.80", "LCM 400 Free 4:27.64",
    "SCY 500 Free 4:51.33", "LCM 100 Back 1:07.04", "SCY 50 Breast 32.38", "SCY 100 IM 56.49", "SCY 400 IM 4:29.16",
  ]);
  assert.strictEqual(skipped.length, 1); // the 25 Free
});

test("NCAA event filter", () => {
  for (const [c, ev] of [["SCY", "1000 Free"], ["LCM", "800 Free"], ["SCY", "50 Back"], ["LCM", "50 Breast"], ["SCY", "50 Fly"]])
    assert.strictEqual(E.isNcaaEvent(ev, c), false, `${c} ${ev}`);
  for (const [c, ev] of [["SCY", "50 Free"], ["SCY", "1650 Free"], ["LCM", "1500 Free"], ["LCM", "400 Free"], ["SCY", "400 IM"]])
    assert.strictEqual(E.isNcaaEvent(ev, c), true, `${c} ${ev}`);
});

console.log(`${passed} tests passed`);
