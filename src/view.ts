import {
  keys,
  definitions,
  delta,
  type Key,
  type Sample,
  type Bases,
} from "./metrics.ts";
import { esc, fmt, pct } from "./reports.ts";
import { type Report, type Result } from "./session.ts";
import { type Ref } from "./protocol.ts";
export const $ = (id: string) => document.getElementById(id)!;
export const input = (id: string) => $(id) as HTMLInputElement;
export const value = (id: string) => input(id).value;
export const checked = (id: string) => input(id).checked;
export const text = (id: string, v: unknown) => ($(id).textContent = String(v));
export const html = (id: string, v: string) => ($(id).innerHTML = v);
export const click = (id: string, fn: () => void) => ($(id).onclick = fn);
export const clock = (n: number) =>
  [Math.floor(n / 60), Math.floor(n % 60)]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
export const btn = (s: string, fn: () => void, cls = "") => {
  let b = document.createElement("button");
  b.textContent = s;
  b.onclick = fn;
  b.className = cls;
  return b;
};
export const display = (k: Key, v?: number | null, signed = false) =>
  fmt(v, definitions[k][5], signed);
export function plots(id: string) {
  html(
    id,
    keys
      .map(
        (k) =>
          `<div class="graph"><div><span>${definitions[k][0]}</span><b></b><span></span></div><canvas aria-label="${definitions[k][0]} trace"></canvas></div>`,
      )
      .join(""),
  );
}
export function draw(
  id: string,
  points: Sample[],
  base: Bases,
  from: number,
  to: number,
  at: number,
  markers: number[] = [],
) {
  const current = points.findLast((p) => p.t <= at + 0.0001 && p.t >= from);
  const p = current && at - current.t < 0.31 ? current : null;
  const data = points.filter((s) => s.t >= from && s.t <= to);
  const span = Math.max(0.1, to - from);
  keys.forEach((k, i) => {
    const row = $(id).children[i] as HTMLElement;
    if (id === "replay") row.hidden = !checked("show" + k);
    if (!row.offsetWidth) return;
    const [, title, color, lo, hi] = definitions[k],
      v = p?.[k],
      b = base[k]?.value;
    const num = row.querySelector("b")!;
    num.style.color = color;
    num.textContent = display(k, v) + " " + title;
    row.querySelectorAll("span")[1].textContent =
      v == null
        ? p?.reasons?.[k] || "No reading"
        : b == null
          ? "No reference"
          : "Δ " + display(k, delta(v, b), true);
    const canvas = row.querySelector("canvas")!,
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    if (
      canvas.width !== Math.round(w * ratio) ||
      canvas.height !== Math.round(h * ratio)
    ) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    const c = canvas.getContext("2d")!;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);
    const x = (t: number) => (w * (t - from)) / span,
      y = (z: number) =>
        Math.max(2, Math.min(h - 2, h - 2 - ((h - 4) * (z - lo)) / (hi - lo)));
    const line = (
      a: number,
      b: number,
      d: number,
      e: number,
      color: string,
    ) => {
      c.strokeStyle = color;
      c.beginPath();
      c.moveTo(a, b);
      c.lineTo(d, e);
      c.stroke();
    };
    c.lineWidth = 1;
    for (let j = 0; j <= 10; j++)
      line((j * w) / 10, 0, (j * w) / 10, h, "#243849");
    for (let j = 0; j <= 3; j++)
      line(0, (j * h) / 3, w, (j * h) / 3, "#243849");
    if (b != null) {
      c.setLineDash([5, 4]);
      line(0, y(b), w, y(b), "#879eb0");
      c.setLineDash([]);
    }
    for (const t of markers)
      if (t >= from && t <= to) line(x(t), 0, x(t), h, "#987b58");
    c.strokeStyle = color;
    c.beginPath();
    c.lineWidth = 1.8;
    let prev = -1;
    for (const s of data) {
      const z = s[k];
      if (z == null) {
        prev = -1;
        continue;
      }
      if (prev < 0 || s.t - prev > 0.25) c.moveTo(x(s.t), y(z));
      else c.lineTo(x(s.t), y(z));
      prev = s.t;
    }
    c.stroke();
    if (id === "replay") line(x(at), 0, x(at), h, "#ffffff");
  });
}
export function table(head: string[], rows: unknown[][]) {
  return `<div class="scroll"><table><thead><tr>${head.map((h) => "<th>" + esc(h) + "</th>").join("")}</tr></thead><tbody>${rows.map((row) => "<tr>" + row.map((c) => "<td>" + esc(c ?? "—") + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`;
}
export function summary(r: Report, e: Result, ref: Ref, paper = false) {
  const bas = r.references[ref];
  let info = "";
  const rows = keys.map((k) => {
    const [name, unit, , , , , device, why] = definitions[k],
      a = e.stats[k],
      b = bas[k];
    const change = delta(a.value, b?.value);
    const excluded = Object.entries(a.excluded)
      .map(([reason, count]) => reason + " × " + count)
      .join(", ");
    const quality =
      a.value == null
        ? "Unavailable · " + a.reason
        : b?.value == null
          ? "Recalibrate · " + (b?.reason || "No reference")
          : a.coverage == null
            ? "Unknown"
            : a.coverage < 0.9
              ? "Limited"
              : "Ready";
    const window = fmt(a.start) + " – " + fmt(a.end);
    info += `<details><summary>${name} · ${esc(quality)}</summary><p>${why} Accepted window ${window} s. Reference ${fmt(b?.start)} – ${fmt(b?.end)} s. Exclusions by 100 ms tick — ${esc(excluded || "none reported")}. Robust change ${fmt(change != null && b?.scale ? change / b.scale : null, 2)} MAD units.</p></details>`;
    return [
      name + " (" + unit + ")",
      display(k, a.value),
      display(k, b?.value),
      display(
        k,
        ref === e.reference && ["quiet", "speech"].includes(e.type)
          ? null
          : change,
        true,
      ),
      fmt(a.valid),
      pct(a.coverage),
      window,
      quality + (paper && excluded ? " · " + excluded : ""),
    ];
  });
  const none = !keys.some((k) => e.stats[k].value != null);
  return (
    (none
      ? "<p>Insufficient signal. Check lighting, microphone permission and sensor contact. Repeat calibration in a new session.</p>"
      : "") +
    table(
      [
        "Feature",
        "Mean",
        "Base",
        "Δ",
        "Valid s",
        "Coverage",
        "Window s",
        "Quality",
      ],
      rows,
    ) +
    `<p>${e.stats.eye.value == null || r.version === 1 ? "Blink timing unavailable" : e.blinks.length + " blinks" + (e.blinks.length ? " (" + esc(e.blinks.join(", ")) + " ms)" : "")} · Noise floor ${fmt(e.noiseFloor)} dBFS · Quiet ${fmt(e.quiet_s)} s</p>` +
    (e.drift.length
      ? "<p>Recovery drift above three robust scales · " +
        esc(e.drift.join(", ")) +
        "</p>"
      : "") +
    (paper ? "" : info)
  );
}
export function responses(r: Report) {
  return table(
    ["Task", "Prompt", "Response", "Outcome", "Latency s", "Familiarity"],
    r.events
      .filter((e) => e.options.length)
      .map((e) => [
        e.type,
        e.prompt,
        e.answer,
        e.answer == null
          ? e.reason === "finished"
            ? "Unanswered"
            : e.reason
          : e.correct == null
            ? e.type === "recognition"
              ? "Cue skipped"
              : "Self-report"
            : e.correct
              ? "Correct"
              : "Incorrect",
        fmt(e.latency_s, 3),
        e.familiarity,
      ]),
  );
}
export function metadata(r: Report) {
  return (
    `<p>${esc(r.protocol.name)} · ${esc(r.created)} · ${esc(r.source)} · algorithm ${esc(r.versions.algorithm)} · seed ${esc(r.seed ?? "unknown")}</p>
 <p>${esc(r.errors.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" · "))}</p>
 <p>Changes use the selected personal reference. Coverage uses elapsed active time. Noise floor is the 10th percentile of sound levels. Quiet means below −55 dBFS. Head roll is image-plane geometry. Blink timing is approximate. Missing results stay blank.</p>
 <p>Voluntary practice only. No prediction model is enabled. These observations cannot establish truth, intent, guilt, hidden knowledge or diagnosis.</p>
 <pre>${esc(JSON.stringify(r.devices, null, 2))}</pre>` +
    table(
      ["Active s", "Event", "Note"],
      r.timeline.map((m) => [fmt(m.t, 2), m.action, m.note]),
    )
  );
}
export function printView(r: Report) {
  const label = r.source === "simulated" ? "SIMULATED" : "LIVE SOURCE";
  html(
    "print",
    `<div class="stamp">ARGUS · ${label}</div><h2>ARGUS / ${label} session</h2>${metadata(r)}<h2>Task responses</h2>${responses(r)}` +
      r.events
        .map(
          (e) =>
            `<section><h3>${label} · ${esc(e.type)} · ${fmt(e.start_s)} s + ${fmt(e.duration_s)} s · ${esc(e.reason)}</h3><p>${esc(e.prompt)} · ${esc(e.reference)} reference</p>${summary(r, e, e.reference, true)}</section>`,
        )
        .join(""),
  );
  document.title = "ARGUS-" + r.source + "-report";
  window.print();
  document.title = "ARGUS · Session studio";
}
export class Replay {
  r: Report;
  index = 0;
  at = 0;
  from = 0;
  to = 0;
  total: number;
  timer = 0;
  constructor(r: Report) {
    this.r = r;
    const last = r.events.at(-1)!;
    this.total = last.start_s + last.duration_s;
    input("scrub").max = String(this.total);
    html(
      "channels",
      keys
        .map(
          (k, i) =>
            `<label><input type="checkbox" id="show${k}" ${i < 4 ? "checked" : ""}>${definitions[k][0]}</label>`,
        )
        .join(""),
    );
    $("channels").onchange = () => this.paint();
    plots("replay");
    text("events", "");
    r.events.forEach((e, i) =>
      $("events").append(
        btn(
          clock(e.start_s) + "  " + e.type + (e.attempt ? " · retry" : ""),
          () => {
            this.stop();
            this.select(i, true);
          },
        ),
      ),
    );
    html("answers", responses(r));
    html("details", metadata(r));
    $("ref").onchange = () => this.refresh();
    click("full", () => {
      this.from = 0;
      this.to = this.total;
      this.paint();
    });
    click("play", () => this.play());
    input("scrub").oninput = () => this.seek(Number(value("scrub")));
    this.select(0, true);
  }
  select(i: number, zoom: boolean) {
    this.index = i;
    const e = this.r.events[i];
    if (zoom) {
      this.from = e.start_s;
      this.to = e.start_s + e.duration_s;
      this.at =
        this.r.samples.find((p) => p.t > this.from && p.t <= this.to)?.t ??
        this.from;
    }
    input("ref").value = e.reference;
    Array.from($("events").children).forEach((el, j) =>
      el.classList.toggle("active", i === j),
    );
    this.refresh();
  }
  refresh() {
    const e = this.r.events[this.index];
    text("selected", e.type + " · " + e.prompt);
    html("summary", summary(this.r, e, value("ref") as Ref));
    this.paint();
  }
  paint() {
    text("pos", clock(this.at) + " / " + clock(this.total));
    input("scrub").value = String(this.at);
    draw(
      "replay",
      this.r.samples,
      this.r.references[value("ref") as Ref],
      this.from,
      this.to,
      this.at,
      this.r.timeline.map((m) => m.t),
    );
  }
  seek(t: number) {
    this.at = Math.min(t, this.total);
    if (t < this.from || t > this.to) {
      this.from = 0;
      this.to = this.total;
    }
    const i = Math.max(
      0,
      this.r.events.findLastIndex((e) => e.start_s <= t),
    );
    if (i !== this.index) this.select(i, false);
    else this.paint();
  }
  stop() {
    clearInterval(this.timer);
    this.timer = 0;
    text("play", "▶︎ Play");
  }
  play() {
    if (this.timer) return this.stop();
    if (this.at >= this.total) this.seek(0);
    text("play", "Pause");
    let then = performance.now();
    this.timer = window.setInterval(() => {
      const now = performance.now();
      this.seek(this.at + ((now - then) / 1000) * Number(value("speed")));
      then = now;
      if (this.at >= this.total) this.stop();
    }, 80);
  }
}
