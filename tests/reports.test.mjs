import test from "node:test";
import assert from "node:assert/strict";
import { csv, importReport, compare } from "../src/reports.ts";
import { Session } from "../src/session.ts";
import { preset } from "../src/protocol.ts";
import { simulated } from "../src/metrics.ts";
import { readFileSync } from "node:fs";
test("v0.1 migration preserves unknowns and protects spreadsheets", () => {
  const r = importReport(
    JSON.parse(readFileSync("samples/simulated-v01.json", "utf8")),
  );
  assert.equal(r.references.quiet.hr.value, 70);
  assert.equal(r.references.speech.hr, undefined);
  assert.equal(r.events[0].stats.hr.value, 60);
  assert.equal(r.events[0].stats.pose.value, null);
  assert.equal(csv(r, true).split("\r\n")[0].split(",").length, 12);
  r.events[0].answer = "=2+2";
  assert.ok(csv(r, true).includes("'=2+2"));
});
test("strict sources, malformed time order, comparable sessions and stable speech reference", () => {
  const s = new Session(preset("Short demo"), 19);
  s.order[2].reference = "speech";
  s.begin(0);
  for (let i = 1; i <= 150; i++) {
    const p = simulated(i / 10, false, false);
    p.audio = i <= 60 ? -60 : i <= 120 ? -30 : -40;
    s.record(p);
    if ([60, 120, 150].includes(i)) s.finish(i * 100);
  }
  s.finish(15500, "ended");
  const r = s.report();
  assert.equal(r.events[2].change.audio, -10);
  assert.ok(compare(r, structuredClone(r)).length);
  const wrong = { ...r, source: "live" };
  assert.throws(() => compare(r, wrong));
  assert.throws(() =>
    importReport({ ...r, samples: r.samples.slice().reverse() }),
  );
  assert.throws(() => importReport({ ...r, source: "unknown" }));
});
