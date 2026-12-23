import {
  definitions,
  keys,
  summarize,
  delta,
  type Sample,
  type Key,
  type Stat,
} from "./metrics.ts";
import { validate, demand, make, type Kind, type Ref } from "./protocol.ts";
import { type Report, type Result, versions } from "./session.ts";
export const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
export function importReport(x: any): Report {
  const legacy = x?.version === 1;
  demand(
    x &&
      typeof x === "object" &&
      x.consented !== undefined &&
      (!x.consented || typeof x.consented === "object"),
    "Missing consent field.",
  );
  demand(
    (legacy || x?.version === 2) &&
      ["live", "simulated"].includes(x.source) &&
      Array.isArray(x.samples) &&
      x.samples.length <= 36000 &&
      Array.isArray(x.events) &&
      x.events.length > 0 &&
      x.events.length <= 40 &&
      x.units &&
      Array.isArray(x.errors),
    "Unsupported or empty ARGUS report.",
  );
  let last = -1;
  for (const p of x.samples) {
    demand(
      finite(p.t) &&
        p.t >= 0 &&
        p.t >= last &&
        p.t <= 3600 &&
        keys.every((k) => p[k] == null || finite(p[k])),
      "Invalid trace or time order.",
    );
    last = p.t;
    if (legacy) {
      p.reasons = {};
      p.starts = {};
    }
  }
  if (legacy) {
    demand(x.baseline && "consented" in x, "Missing v0.1 metadata.");
    x.versions = { ...versions, feature: 1, algorithm: "0.1" };
    x.references = { quiet: {}, speech: {} };
    x.devices = {};
    x.timeline = [];
    x.protocol = { name: "v0.1 import", steps: [], version: 1 };
    x.created = x.consented?.at ?? "Unknown";
    for (const k of keys)
      if (finite(x.baseline[k]))
        x.references.quiet[k] = {
          value: x.baseline[k],
          start: null,
          end: null,
          scale: null,
          coverage: null,
          valid: null,
          n: null,
          reason: "",
          excluded: {},
        };
    x.events = x.events.map((old: any, i: number) => {
      const type: Kind =
        (
          {
            "Quiet baseline": "quiet",
            "Neutral speech": "speech",
            "Memory cue": "cue",
            "Timed arithmetic": "arithmetic",
            Recognition: "recognition",
            Recovery: "recovery",
          } as Record<string, Kind>
        )[old.name] ??
        (
          [
            "quiet",
            "speech",
            "cue",
            "arithmetic",
            "recognition",
            "recovery",
          ] as const
        )[i] ??
        "question";
      const data = x.samples.filter(
        (p: Sample) => p.t >= old.start_s && p.t < old.start_s + old.duration_s,
      );
      const stats = summarize(data, old.start_s, old.duration_s);
      for (const k of keys) {
        const known = finite(old.avg?.[k]);
        stats[k] = {
          ...stats[k],
          value: known ? old.avg[k] : null,
          reason: known ? "" : "Unknown in v0.1",
          coverage: old.coverage?.[k] ?? null,
          valid: null as any,
          start: null,
          end: null,
          scale: null,
          excluded: {},
        };
      }
      return {
        ...make(type, "s" + i),
        ...old,
        reference: "quiet",
        prompt: old.title || old.name,
        options: old.options || [],
        expected: old.expected || "",
        correct: old.correct ?? null,
        stats,
        attempt: 0,
        blinks: [],
        quiet_s: null,
        noiseFloor: null,
        familiarity: null,
        drift: [],
      };
    });
  } else {
    validate(x.protocol);
    demand(
      x.source === "simulated"
        ? x.consented === null
        : typeof x.consented?.persist === "boolean",
      "Invalid consent scope.",
    );
    demand(
      x.timeline.every(
        (m: any) =>
          m &&
          finite(m.t) &&
          typeof m.action === "string" &&
          typeof m.note === "string",
      ),
      "Invalid timeline.",
    );
    demand(
      Array.isArray(x.order) &&
        x.order.length === x.protocol.steps.length &&
        x.versions?.report === 2,
      "Missing run configuration.",
    );
    demand(
      x.versions?.algorithm === versions.algorithm &&
        x.references?.quiet &&
        x.references.speech &&
        Array.isArray(x.timeline) &&
        x.devices &&
        keys.every((k) => x.units[k] === definitions[k][1]),
      "Unsupported report schema or units.",
    );
  }
  last = 0;
  for (const e of x.events) {
    demand(
      typeof e.prompt === "string" &&
        typeof e.type === "string" &&
        Array.isArray(e.options) &&
        e.options.every((v: unknown) => typeof v === "string") &&
        ["quiet", "speech"].includes(e.reference) &&
        Array.isArray(e.blinks) &&
        Array.isArray(e.drift) &&
        finite(e.start_s) &&
        e.start_s >= last - 0.001 &&
        finite(e.duration_s) &&
        e.duration_s >= 0 &&
        e.start_s + e.duration_s <= 3600,
      "Invalid event.",
    );
    last = e.start_s + e.duration_s;
    for (const k of keys) {
      const a = e.stats[k];
      demand(
        e.change &&
          (e.change[k] == null || finite(e.change[k])) &&
          (!e.blinks.length || e.blinks.every(finite)),
        "Invalid measurement.",
      );
      if (!legacy) {
        const ref = x.references[e.reference][k];
        demand(
          !ref || ref.value === null || finite(ref.value),
          "Invalid reference.",
        );
        if (!["quiet", "speech"].includes(e.type))
          demand(
            e.change[k] === delta(a.value, ref?.value),
            "Inconsistent signed change.",
          );
      }
      demand(
        a &&
          a.excluded &&
          (a.value === null || finite(a.value)) &&
          (legacy ||
            (finite(a.coverage) &&
              a.coverage >= 0 &&
              a.coverage <= 1 &&
              finite(a.valid))),
        "Invalid quality record.",
      );
    }
  }
  return x;
}
function field(v: unknown) {
  if (v == null) return "";
  if (typeof v === "number") return String(v);
  let s = String(v).replace(/[\r\n]/g, " ");
  if (/^\s*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
export function csv(r: Report, compat = false) {
  const head =
    "source,event,start_s,duration_s,pulse_delta_bpm,eye_delta,mouth_delta,audio_delta_db,answer,correct,latency_s,status".split(
      ",",
    );
  if (!compat)
    head.push(
      "id",
      "prompt",
      "reference",
      "familiarity",
      "recovery_drift",
      ...keys.flatMap((k) =>
        [
          "value",
          "unit",
          "baseline",
          "delta",
          "valid_s",
          "coverage",
          "reason",
          "excluded",
          "from",
          "to",
        ].map((c) => k + "_" + c),
      ),
    );
  return [
    head.join(","),
    ...r.events.map((e) => {
      const row: unknown[] = [
        r.source,
        (e as any).name ?? e.type,
        e.start_s,
        e.duration_s,
        e.change.hr,
        e.change.eye,
        e.change.mouth,
        e.change.audio,
        e.answer,
        e.correct,
        e.latency_s,
        e.reason,
      ];
      if (!compat)
        row.push(
          e.id,
          e.prompt,
          e.reference,
          e.familiarity,
          e.drift.join(" "),
          ...keys.flatMap((k) => {
            const a = e.stats[k];
            return [
              a.value,
              definitions[k][1],
              r.references[e.reference][k]?.value,
              e.change[k],
              a.valid,
              a.coverage,
              a.reason,
              JSON.stringify(a.excluded),
              a.start,
              a.end,
            ];
          }),
        );
      return row.map(field).join(",");
    }),
  ].join("\r\n");
}
export const fmt = (v: number | null | undefined, n = 1, signed = false) =>
  v != null && Number.isFinite(v)
    ? (signed && v > 0 ? "+" : "") + v.toFixed(n)
    : "—";
export const pct = (v: number | null) =>
  v == null ? "—" : Math.round(v * 100) + "%";
export function compare(r: Report, b: Report) {
  demand(
    r.source === b.source &&
      r.version === 2 &&
      b.version === 2 &&
      r.versions.algorithm === b.versions.algorithm,
    "Source or feature versions differ.",
  );
  demand(
    JSON.stringify(r.protocol) === JSON.stringify(b.protocol) &&
      JSON.stringify(r.units) === JSON.stringify(b.units),
    "Protocol, baseline definitions or units differ.",
  );
  if (r.source === "live")
    demand(
      r.devices.rig &&
        r.devices.rig === b.devices.rig &&
        ["camera", "mic"].every(
          (k) => JSON.stringify(r.devices[k]) === JSON.stringify(b.devices[k]),
        ) &&
        !!r.consented?.serial === !!b.consented?.serial,
      "Set the same equipment ID and match input settings to compare live reports.",
    );
  return r.events.flatMap((e) => {
    const prior = b.events.find(
      (a) =>
        a.id === e.id &&
        a.reference === e.reference &&
        a.attempt === e.attempt &&
        a.reason === "finished",
    );
    if (!prior || e.reason !== "finished") return [];
    return keys.flatMap((k) => {
      let diff = delta(e.change[k], prior.change[k]);
      return diff == null
        ? []
        : [
            e.type +
              " · " +
              definitions[k][0] +
              " " +
              fmt(diff, definitions[k][5], true) +
              " " +
              definitions[k][1],
          ];
    });
  });
}
