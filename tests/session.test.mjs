import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../src/session.ts";
import { preset, validate, ordered } from "../src/protocol.ts";
import { delta, summarize, sound } from "../src/metrics.ts";
function retry() {
  const s = new Session(preset("Short demo"), 73);
  s.setup();
  s.grant({ camera: true, mic: true, serial: false });
  s.ready(true);
  s.begin(0);
  for (let i = 1; i <= 60; i++)
    s.record({
      t: i / 10,
      starts: {},
      audio: -40,
      voice: 0,
      reasons: {
        eye: "Face lost",
        mouth: "Face lost",
        pose: "Face lost",
        hr: "No USB",
      },
    });
  s.finish(6000);
  assert.equal(s.state, "calibration");
  assert.deepEqual(s.weak, ["eye", "mouth", "pose"]);
  s.decide(6500, "retry");
  return s;
}
test("only failed features replace references and report preserves failure", () => {
  const s = retry();
  for (let i = 1; i <= 60; i++)
    s.record({
      t: 6 + i / 10,
      starts: {},
      audio: -26,
      eye: 0.3,
      mouth: 0.1,
      pose: 0,
      reasons: { hr: "No USB" },
    });
  s.finish(12500);
  s.finish(13500, "ended");
  const r = JSON.parse(JSON.stringify(s.report()));
  assert.equal(r.references.quiet.audio.value, -40);
  assert.equal(r.references.quiet.audio.end, 6);
  assert.equal(r.references.quiet.eye.end, 12);
  assert.equal(r.events[0].stats.eye.reason, "Face lost");
  assert.equal(r.events[1].stats.hr.value, null);
  assert.equal(r.events[1].stats.hr.reason, "No USB");
});
test("withdrawal preempts late data", () => {
  const s = retry();
  s.withdraw();
  s.record({ t: 9 });
  s.finish(9000);
  assert.equal(s.events.length + s.samples.length + s.timeline.length, 0);
  assert.equal(s.consented, null);
  assert.throws(() => s.report());
});
test("baseline, clipping, gaps and stale windows", () => {
  assert.equal(delta(60, 70), -10);
  assert.equal(delta(5, 0), 5);
  assert.equal(delta(null, 2), null);
  assert.equal(sound(new Float32Array(30)).reason, "Digital silence");
  assert.match(sound(new Float32Array(32).fill(1)).reason, /Clipped/);
  assert.equal(
    summarize([{ t: 3, hr: 77, reasons: {}, starts: { hr: 0 } }], 2, 1).hr
      .coverage,
    0,
  );
});
test("protocol validation, order and pause", () => {
  const p = preset("Standard");
  assert.deepEqual(ordered(p, 7), ordered(p, 7));
  p.steps[2].onSkip = "s2";
  assert.throws(() => validate(p));
  p.steps[2].onSkip = "";
  p.steps[3].prompt = "<script>";
  assert.throws(() => validate(p));
  const s = new Session(preset("Practice"), 6);
  s.begin(100);
  s.pause(1100);
  s.resume(5100);
  s.finish(6100, "ended");
  assert.equal(s.events[0].duration_s, 2);
});
test("missing VAD cannot trigger a microphone retry with healthy levels", () => {
  const s = new Session(preset("Short demo"), 33);
  s.setup();
  s.grant({ mic: true, camera: false, serial: false });
  s.ready(true);
  s.begin(0);
  for (let i = 1; i <= 60; i++)
    s.record({
      t: i / 10,
      audio: -30,
      reasons: { voice: "Voice detector unavailable" },
      starts: {},
    });
  s.finish(6000);
  assert.equal(s.references.quiet.voice.value, null);
  assert.equal(s.references.quiet.audio.value, -30);
  assert.equal(s.current.type, "speech");
});
