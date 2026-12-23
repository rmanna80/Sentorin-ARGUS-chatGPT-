import { mean } from "./metrics.ts";
export type Packet = {
  ms: number;
  ir: number;
  red?: number;
  seq?: number;
  a: number[];
  gyro?: number[];
  flags: number;
};
export function crc(line: string) {
  let c = 65535;
  for (let i = 0; i < line.length; i++) {
    c ^= line.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++)
      c = ((c << 1) ^ (c & 32768 ? 0x1021 : 0)) & 65535;
  }
  return c.toString(16).padStart(4, "0").toUpperCase();
}
export function parse(line: string): Packet | null {
  if (line.length > 104) return null;
  const v2 = line.startsWith("A2,");
  if (v2) {
    if (line.at(-5) !== "*" || crc(line.slice(0, -5)) !== line.slice(-4))
      return null;
    line = line.slice(3, -5);
  }
  const parts = line.split(",");
  if (parts.some((s) => !(v2 ? /^-?\d+$/ : /^-?\d+(?:\.\d+)?$/).test(s)))
    return null;
  const n = parts.map(Number);
  if (v2 ? ![8, 11].includes(n.length) : n.length !== 5) return null;
  const [ms, ir] = v2 ? [n[1], n[3]] : n;
  const a = v2 ? n.slice(4, 7).map((x) => x / 1000) : n.slice(2);
  const uint = (x: number, max: number) =>
    Number.isInteger(x) && x >= 0 && x <= max;
  if (
    !uint(ms, 4294967295) ||
    !uint(ir, 262143) ||
    a.some((x) => Math.abs(x) > 16)
  )
    return null;
  if (!v2) return { ms, ir, a, flags: 0 };
  if (!uint(n[0], 4294967295) || !uint(n[2], 262143) || !uint(n.at(-1)!, 255))
    return null;
  const gyro = n.length === 11 ? n.slice(7, 10).map((x) => x / 10) : undefined;
  return gyro?.some((x) => Math.abs(x) > 2000)
    ? null
    : { ms, ir, a, seq: n[0], red: n[2], gyro, flags: n.at(-1)! };
}
export function motion(x: Packet[]) {
  return Math.sqrt(
    [0, 1, 2].reduce((s, j) => {
      const axis = x.map((r) => r.a[j]),
        m = mean(axis);
      return s + mean(axis.map((v) => (v - m) ** 2));
    }, 0),
  );
}
export function estimate(x: Packet[]): {
  hr?: number;
  why: string;
  periodicity?: number;
} {
  if (x.length !== 800) return { why: "Collecting 8 s" };
  if (x.some((r, i) => r.flags || (i && Math.abs(r.ms - x[i - 1].ms - 10) > 3)))
    return { why: "Timing gap or device fault" };
  const ir = x.map((r) => r.ir),
    dc = mean(ir);
  if (dc < 100 || Math.min(...ir) < 2 || Math.max(...ir) >= 262143)
    return { why: "Check contact or clipping" };
  if (motion(x) > 0.08) return { why: "Excess motion" };
  const y = ir.slice(50, -50).map((v, i) => v - mean(ir.slice(i, i + 101)));
  if (Math.sqrt(mean(y.map((v) => v * v))) / dc < 0.0005)
    return { why: "Flat or weak pulse" };
  const ac: number[] = [];
  for (let lag = 0; lag <= 151; lag++) {
    let a = 0,
      b = 0,
      c = 0;
    for (let i = lag; i < y.length; i++) {
      a += y[i] * y[i - lag];
      b += y[i] ** 2;
      c += y[i - lag] ** 2;
    }
    ac.push(a / Math.sqrt(b * c));
  }
  const peaks = ac.map((z, i) =>
    i >= 34 && z > ac[i - 1] && z >= ac[i + 1] ? z : -1,
  );
  const best = Math.max(...peaks),
    lag = peaks.findIndex((n) => n > 0.6 && n >= best * 0.9);
  return lag < 0
    ? { why: "Irregular pulse" }
    : { why: "", hr: 6000 / lag, periodicity: ac[lag] };
}
export class Sensor {
  rows: Packet[] = [];
  last?: Packet;
  arrival = -Infinity;
  offset = 0;
  start = 0;
  checked = -Infinity;
  pulse: ReturnType<typeof estimate> = { why: "Collecting 8 s" };
  diag = {
    lost: 0,
    bad: 0,
    segments: 0,
    maxJitterMs: 0,
    driftMs: 0,
    rateHz: 0,
    depth: 0,
    packets: 0,
    stale: 0,
  };
  reset() {
    this.rows = [];
    this.last = undefined;
    this.checked = -Infinity;
    this.pulse = { why: "Collecting 8 s" };
  }
  push(line: string, now: number) {
    const p = parse(line),
      d = this.diag;
    if (!p || p.flags) {
      d.bad++;
      this.reset();
      return;
    }
    const prev = this.last;
    if (prev) {
      const dt = p.ms - prev.ms;
      const step =
        p.seq != null && prev.seq != null
          ? p.seq - prev.seq
          : Math.round(dt / 10);
      if (
        step !== 1 ||
        Math.abs(dt - 10) > 3 ||
        now - this.arrival > 400 ||
        (prev.seq == null) !== (p.seq == null)
      ) {
        if (step > 1) d.lost += step - 1;
        this.reset();
      } else
        d.maxJitterMs = Math.max(
          d.maxJitterMs,
          Math.abs(now - this.arrival - dt),
        );
    }
    if (!this.last) {
      this.offset = now - p.ms;
      this.start = p.ms;
      d.segments++;
    }
    d.driftMs = now - p.ms - this.offset;
    this.rows.push(p);
    if (this.rows.length > 800) this.rows.shift();
    this.last = p;
    this.arrival = now;
    d.depth = this.rows.length;
    d.packets++;
    if (d.depth > 1)
      d.rateHz = ((d.depth - 1) * 1000) / (p.ms - this.rows[0].ms);
  }
  read(now: number) {
    if (now - this.arrival > 400) {
      if (this.last) this.diag.stale++;
      this.reset();
      return { why: "No recent USB data" };
    }
    if (now - this.checked >= 500) {
      this.checked = now;
      this.pulse = estimate(this.rows);
    }
    return {
      ...this.pulse,
      movement:
        this.rows.length >= 100 ? motion(this.rows.slice(-100)) : undefined,
    };
  }
}
