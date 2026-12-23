import { ordered, demand, type Plan, type Step, type Ref } from "./protocol.ts";
import {
  keys,
  definitions,
  delta,
  summarize,
  type Sample,
  type Scope,
  type Bases,
  type Stats,
  type Key,
} from "./metrics.ts";
export type Stage =
  | "idle"
  | "consent"
  | "connecting"
  | "check"
  | "running"
  | "paused"
  | "calibration"
  | "review"
  | "failed"
  | "withdrawn";
export type Source = "simulated" | "live";
export type Mark = { t: number; action: string; note: string; wall: number };
export type Result = Omit<Step, "correct"> & { expected: string } & {
  start_s: number;
  duration_s: number;
  reason: string;
  answer: string | null;
  latency_s: number | null;
  correct: boolean | null;
  familiarity: number | null;
  stats: Stats;
  change: Record<Key, number | null>;
  blinks: number[];
  quiet_s: number | null;
  noiseFloor: number | null;
  attempt: number;
  drift: string[];
};
export const versions = {
  session: 2,
  protocol: 2,
  event: 2,
  feature: 2,
  quality: 2,
  consent: 2,
  report: 2,
  algorithm: "0.2.0",
};
export class Session {
  state: Stage = "idle";
  source: Source = "simulated";
  consented: Scope | null = null;
  protocol: Plan;
  seed: number;
  order: Step[];
  index = 0;
  attempt = 0;
  created = new Date().toISOString();
  references: Record<Ref, Bases> = { quiet: {}, speech: {} };
  events: Result[] = [];
  samples: Sample[] = [];
  timeline: Mark[] = [];
  errors: string[] = [];
  devices: Record<string, unknown> = {};
  t = 0;
  start = 0;
  first = 0;
  origin = 0;
  anchor = 0;
  offset = 0;
  answer: string | null = null;
  latency: number | null = null;
  familiarity: number | null = null;
  weak: Key[] = [];
  onsets: number[] = [];
  constructor(p: Plan, seed: number) {
    this.protocol = structuredClone(p);
    this.seed = seed;
    this.order = ordered(p, seed);
  }
  get current() {
    return this.order[this.index];
  }
  get elapsed() {
    return this.t - this.start;
  }
  private move(next: Stage, ...from: Stage[]) {
    demand(from.includes(this.state), "Invalid session transition");
    this.state = next;
  }
  setup() {
    this.move("consent", "idle");
    this.source = "live";
  }
  grant(scope: Scope) {
    demand(scope.camera || scope.mic || scope.serial, "Choose an input");
    this.move("connecting", "consent", "failed");
    this.consented = { ...scope };
  }
  ready(ok: boolean) {
    this.move(ok ? "check" : "failed", "connecting");
  }
  mark(action: string, note = "") {
    this.timeline.push({ action, note, t: this.t, wall: Date.now() });
  }
  begin(now: number) {
    this.move("running", this.source === "live" ? "check" : "idle");
    this.origin = now;
    this.present(now);
  }
  present(now: number) {
    this.anchor = now;
    this.offset = this.start = this.t;
    this.first = this.samples.length;
    this.answer = this.latency = this.familiarity = null;
    this.onsets.push(now);
    this.mark("present", this.current.id);
    if (this.current.marker) this.mark("marker", this.current.marker);
  }
  update(now: number) {
    if (this.state === "running")
      this.t = Math.max(this.t, this.offset + (now - this.anchor) / 1000);
  }
  record(p: Sample) {
    if (
      this.state === "running" &&
      p.t >= this.start &&
      p.t > (this.samples.at(-1)?.t ?? -1)
    )
      this.samples.push(p);
  }
  respond(value: string, now: number) {
    this.update(now);
    if (
      this.state !== "running" ||
      this.answer !== null ||
      this.elapsed >= this.current.seconds ||
      !this.current.options.includes(value)
    )
      return;
    this.answer = value;
    this.latency = this.elapsed;
    this.mark("response", value);
  }
  pause(now: number) {
    this.update(now);
    this.move("paused", "running");
    this.mark("pause");
  }
  resume(now: number) {
    this.move("running", "paused");
    this.anchor = now;
    this.offset = this.t;
    this.mark("resume");
  }
  finish(now: number, reason = "finished") {
    if (
      this.state !== "running" &&
      !(reason === "ended" && this.state === "paused")
    )
      return;
    this.update(now);
    const step = this.current,
      ref = step.type === "quiet" || step.type === "speech" ? step.type : null;
    const data = this.samples.slice(this.first),
      stats = summarize(data, this.start, this.elapsed, !!ref);
    const change = {} as Result["change"],
      drift: string[] = [];
    this.weak = [];
    for (const k of keys) {
      const base = this.references[step.reference][k];
      change[k] = ref ? null : delta(stats[k].value, base?.value);
      if (
        step.type === "recovery" &&
        base?.scale &&
        Math.abs(change[k] ?? 0) > 3 * base.scale
      )
        drift.push(k);
      if (
        ref &&
        reason === "finished" &&
        this.references[ref][k]?.value == null
      ) {
        this.references[ref][k] = stats[k];
        // A missing optional speech classifier cannot be repaired by retrying a
        // healthy microphone. Keep its own quality and reference unavailable.
        if (
          k !== "voice" &&
          stats[k].value == null &&
          this.consented?.[definitions[k][6]]
        )
          this.weak.push(k);
      }
    }
    const levels = data
      .map((p) => p.audio)
      .filter((v): v is number => v != null)
      .sort((a, b) => a - b);
    const quiet = data.filter((p) => p.quiet != null);
    const presentedCue = this.events.findLast(
      (e) => e.type === "cue" && e.reason !== "skipped",
    );
    const scorable =
      step.type !== "recognition" || presentedCue?.prompt === step.correct;
    this.events.push({
      ...step,
      expected: step.correct,
      attempt: this.attempt,
      start_s: this.start,
      duration_s: this.elapsed,
      reason,
      answer: this.answer,
      latency_s: this.latency,
      correct:
        this.answer === null || !step.correct || !scorable
          ? null
          : this.answer === step.correct,
      familiarity: this.familiarity,
      stats,
      change,
      drift,
      blinks: data.flatMap((p) => (p.blinkMs ? [p.blinkMs] : [])),
      quiet_s: quiet.length ? quiet.filter((p) => p.quiet).length / 10 : null,
      noiseFloor: levels[Math.floor(levels.length * 0.1)] ?? null,
    });
    this.mark(
      reason === "finished" && step.options.length && this.answer === null
        ? "timeout"
        : reason,
      step.id,
    );
    if (reason === "ended" || this.index === this.order.length - 1) {
      this.state = "review";
      return;
    }
    if (this.weak.length && this.attempt < 2) {
      this.state = "calibration";
      return;
    }
    this.advance(now, reason === "skipped" ? step.onSkip : "");
  }
  advance(now: number, target = "") {
    this.index = target
      ? this.order.findIndex((s) => s.id === target)
      : this.index + 1;
    this.attempt = 0;
    this.present(now);
  }
  decide(now: number, action: "retry" | "extend" | "continue" | "end") {
    this.move(action === "end" ? "review" : "running", "calibration");
    this.mark(action);
    if (action === "end") return;
    if (action === "continue") return this.advance(now);
    this.attempt++;
    if (action === "extend")
      this.current.seconds = Math.min(300, this.current.seconds + 15);
    this.present(now);
  }
  withdraw() {
    this.state = "withdrawn";
    this.samples.length =
      this.events.length =
      this.timeline.length =
      this.errors.length =
      this.order.length =
        0;
    this.consented = null;
    this.references = { quiet: {}, speech: {} };
    this.answer = this.latency = this.familiarity = null;
    this.devices = {};
    this.weak = [];
    this.onsets = [];
  }
  report() {
    demand(this.state === "review", "End the session to export");
    return {
      version: 2,
      versions,
      created: this.created,
      source: this.source,
      consented: this.consented,
      protocol: this.protocol,
      seed: this.seed,
      order: this.order,
      units: {
        t: "seconds",
        ...Object.fromEntries(keys.map((k) => [k, definitions[k][1]])),
      },
      timebase:
        "Monotonic seconds excluding pauses and calibration decisions. Wall markers in Unix ms.",
      sampleHz: 10,
      devices: this.devices,
      references: this.references,
      events: this.events,
      timeline: this.timeline,
      errors: this.errors,
      samples: this.samples,
      model: {
        status: "Abstained",
        reason: "No validated effort model or channel combination",
      },
      limitations:
        "Voluntary practice only. Descriptive measurements cannot establish truth, intent, guilt, hidden knowledge or diagnosis. No raw recordings.",
    };
  }
}
export type Report = ReturnType<Session["report"]>;
