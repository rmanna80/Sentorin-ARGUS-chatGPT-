import { parse, crc, Sensor, estimate } from "../src/serial.ts";
import assert from "node:assert/strict";
import test from "node:test";
const wave = Array.from({ length: 800 }, (_, i) => ({
  ms: 10 * i,
  ir: Math.round(15000 + 2100 * Math.sin((i * Math.PI) / 40)),
  a: [0, 0, 1],
  flags: 0,
}));
test("75 bpm, movement, flatline, timing", () => {
  assert.equal(estimate(wave).hr, 75);
  for (const data of [
    wave.slice(1),
    wave.map((r) => ({ ...r, a: [Math.sin(r.ms), 0, 1] })),
    wave.map((r) => ({ ...r, ir: 14000 })),
    wave.map((r) => ({ ...r, ms: r.ms * 2 })),
  ])
    assert.equal(estimate(data).hr, undefined);
});
test("framing, integrity, reset, drift and staleness", () => {
  assert.equal(crc("123456789"), "29B1");
  const pkt = (n, t) => {
    let body = "A2," + n + "," + t + ",100,110,0,0,1000,0";
    return body + "*" + crc(body);
  };
  assert.equal(parse(pkt(0, 10)).red, 100);
  assert.equal(parse("12,45000,0,0,1").red, undefined);
  for (const bad of [
    "1,,,",
    "1,2,0,0,1,2",
    "1,2,0,0,NaN",
    pkt(1, 20).slice(0, -1),
    pkt(1, 20).replace("110", "111"),
  ])
    assert.equal(parse(bad), null);
  const s = new Sensor();
  s.push(pkt(0, 10), 0);
  s.push(pkt(1, 20), 11);
  assert.equal(s.diag.driftMs, 1);
  s.push(pkt(3, 40), 31);
  s.push(pkt(0, 0), 40);
  assert.equal(s.diag.lost, 1);
  assert.equal(s.diag.segments, 3);
  assert.match(s.read(500).why, /recent/);
});
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
test("independent Python sender reaches sensor adapter, loss is not filled", () => {
  for (const arg of [[], ["--legacy"], ["--motion"]]) {
    const packets = execFileSync(
      process.env.PYTHON || "python",
      ["firmware/simulate.py", "--samples", "800", ...arg],
      { encoding: "utf8" },
    )
      .trim()
      .split(/\r?\n/);
    const sensor = new Sensor();
    packets.forEach((line, i) => sensor.push(line, i * 10));
    assert.equal(sensor.read(8000).hr, arg[0] === "--motion" ? undefined : 75);
  }
  for (const path of ["simulated-a2", "simulated-v1"])
    assert.ok(
      readFileSync("samples/" + path + ".txt", "utf8")
        .trim()
        .split(/\r?\n/)
        .every(parse),
    );
});
