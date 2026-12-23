export const definitions = {
  hr: [
    "Pulse rate",
    "bpm",
    "#51dfc4",
    40,
    180,
    1,
    "serial",
    "Eight-second IR autocorrelation. Motion, weak contact and timing gaps invalidate the window.",
  ],
  eye: [
    "Eye opening",
    "ratio",
    "#83b6ff",
    0,
    0.52,
    3,
    "camera",
    "Mean vertical eyelid separation divided by each eye width.",
  ],
  mouth: [
    "Mouth opening",
    "ratio",
    "#ffbf7b",
    0,
    0.9,
    3,
    "camera",
    "Lip separation divided by mouth width. Geometry only.",
  ],
  audio: [
    "Sound level",
    "dBFS",
    "#c1a0ff",
    -100,
    0,
    1,
    "mic",
    "RMS level relative to digital full scale. Includes background sound.",
  ],
  pose: [
    "Head roll",
    "°",
    "#f09ba8",
    -40,
    40,
    1,
    "camera",
    "Image-plane angle between the outer eye corners.",
  ],
  motion: [
    "Motion",
    "g",
    "#a5d985",
    0,
    0.4,
    3,
    "serial",
    "Combined acceleration variation about the mean over one second.",
  ],
  voice: [
    "Voice activity",
    "fraction",
    "#b5b5ff",
    0,
    1,
    2,
    "mic",
    "Fraction of 20 ms WebRTC VAD frames classified as speech. Background noise can trigger detection.",
  ],
} as const;
export type Key = keyof typeof definitions;
export const keys = Object.keys(definitions) as Key[];
export type Device = "mic" | "camera" | "serial";
export type Scope = {
  mic: boolean;
  camera: boolean;
  serial: boolean;
  persist: boolean;
  transcribe: boolean;
  at: string;
};
export type Sample = {
  t: number;
  reasons: Partial<Record<Key, string>>;
  starts: Partial<Record<Key, number>>;
  ends?: Partial<Record<Key, number>>;
  blinkMs?: number;
  quiet?: boolean;
  metadata?: Record<string, number | string>;
} & Partial<Record<Key, number | null>>;
export type Stat = {
  value: number | null;
  valid: number;
  coverage: number;
  n: number;
  reason: string;
  excluded: Record<string, number>;
  start: number | null;
  end: number | null;
  scale: number | null;
};
export type Stats = Record<Key, Stat>;
export type Bases = Partial<Record<Key, Stat>>;
export const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
export const delta = (a?: number | null, b?: number | null) =>
  a != null && b != null && Number.isFinite(a) && Number.isFinite(b)
    ? a - b
    : null;
const median = (a: number[]) => {
  const b = a.slice().sort((x, y) => x - y);
  return (b[Math.floor((b.length - 1) / 2)] + b[Math.floor(b.length / 2)]) / 2;
};
export function summarize(
  data: Sample[],
  start: number,
  seconds: number,
  baseline = false,
): Stats {
  const out = {} as Stats;
  for (const k of keys) {
    const values: number[] = [],
      excluded: Record<string, number> = Object.create(null);
    let first: number | null = null,
      end: number | null = null,
      last = -1;
    for (const p of data) {
      const a = p.starts[k] ?? p.t,
        b = p.ends?.[k] ?? p.t;
      let why =
        p.reasons[k] ||
        (a < start - 1e-5
          ? "Spans prompts"
          : !Number.isFinite(p[k])
            ? "Missing"
            : b <= last
              ? "Repeated reading"
              : "");
      if (why) {
        excluded[why] = (excluded[why] || 0) + 1;
        continue;
      }
      first ??= a;
      end = b;
      last = b;
      values.push(p[k]!);
    }
    const expected = Math.max(1, Math.round(seconds * 10)),
      n = values.length;
    if (expected > data.length)
      excluded["Sampling gap"] = expected - data.length;
    const coverage = Math.min(1, n / expected),
      valid = Math.min(seconds, n / 10);
    const min = baseline ? (k === "hr" ? 3 : 2) : 0.5;
    const half = Math.floor(n / 2);
    const unstable =
      baseline &&
      n >= 10 &&
      Math.abs(mean(values.slice(0, half)) - mean(values.slice(half))) >
        {
          hr: 12,
          eye: 0.15,
          mouth: 0.45,
          audio: 22,
          pose: 15,
          motion: 0.08,
          voice: 1,
        }[k];
    const reason = unstable
      ? "Unstable reference"
      : valid + 1e-5 < min || coverage < (baseline ? 0.65 : 0.5)
        ? Object.keys(excluded).sort((a, b) => excluded[b] - excluded[a])[0] ||
          "Too short"
        : "";
    const center = median(values),
      mad = 1.4826 * median(values.map((v) => Math.abs(v - center)));
    out[k] = {
      value: reason ? null : mean(values),
      valid,
      coverage,
      n,
      reason,
      excluded,
      start: first,
      end,
      scale: !reason && n >= 30 && mad > 1e-5 ? mad : null,
    };
  }
  return out;
}
export function simulated(t: number, speech: boolean, task: boolean): Sample {
  const w = Math.sin(1.4 * t),
    blink = Math.cos(1.85 * t) > 0.98;
  return {
    t,
    starts: {},
    reasons: {},
    hr: 70 + 4 * w + 2 * Math.sin(t * 3) + (task ? 6 : 0),
    eye: 0.29 + 0.025 * w - (blink ? 0.24 : 0),
    mouth: 0.05 + 0.01 * w + (speech ? 0.38 * Math.abs(Math.sin(t * 5)) : 0),
    audio:
      -70 +
      5 * Math.sin(t * 10) +
      (speech ? 36 * Math.abs(Math.cos(t * 5)) : 0),
    pose: 2 * w,
    motion: 0.01 + 0.005 * w,
    voice: speech ? 1 : 0,
    quiet: !speech,
    ...(!blink && Math.cos(1.85 * (t - 0.1)) > 0.98 ? { blinkMs: 200 } : {}),
  };
}
export function sound(buf: Float32Array) {
  let sq = 0,
    clips = 0;
  for (const v of buf) {
    sq += v * v;
    if (Math.abs(v) >= 0.995) clips++;
  }
  return clips / buf.length >= 0.005
    ? { reason: "Clipped audio" }
    : !sq
      ? { reason: "Digital silence" }
      : { audio: 10 * Math.log10(sq / buf.length), reason: "" };
}
