import { preset, validate, type Plan, type Ref } from "./protocol.ts";
import {
  keys,
  definitions,
  summarize,
  simulated,
  type Sample,
  type Scope,
} from "./metrics.ts";
import { Session, type Report } from "./session.ts";
import { Capture, service, serial, models } from "./devices.ts";
import { builder } from "./builder.ts";
import { seal, purge, unlock } from "./vault.ts";
import { importReport, csv, compare, esc, fmt, pct } from "./reports.ts";
import {
  $,
  text,
  html,
  click,
  checked,
  input,
  value,
  btn,
  clock,
  plots,
  draw,
  Replay,
  printView,
  table,
} from "./view.ts";

const editor = builder(),
  modal = $("modal") as HTMLDialogElement,
  video = $("video") as HTMLVideoElement;
let s: Session | undefined,
  cap: Capture | undefined,
  timer = 0,
  generation = 0,
  page = "home",
  playback: Replay | undefined;
let saved: Awaited<ReturnType<typeof unlock>> = [],
  previous: Report | undefined;
const now = () => performance.now();
const warn = (msg = "") => {
  text("alert", msg);
  $("alert").hidden = !msg;
};
const check = (fn: () => void) => {
  try {
    warn();
    fn();
  } catch (e) {
    warn((e as Error).message);
    window.scrollTo(0, 0);
  }
};
const show = (id: string, on: boolean) => ($(id).hidden = !on);
function go(id: string) {
  if (id !== "history") lock();
  page = id;
  warn();
  document.body.classList.remove("focus");
  document
    .querySelectorAll("main>section")
    .forEach((el) => show(el.id, el.id === id));
  document
    .querySelectorAll("[data-go]")
    .forEach((el) =>
      el.classList.toggle("active", el.getAttribute("data-go") === id),
    );
  show("nav", !["console", "review"].includes(id));
  text("status", "Local only");
  window.scrollTo(0, 0);
}
function ask(title: string, fields: string, label: string, fn: () => void) {
  text("modalTitle", title);
  html("fields", fields);
  text("submit", label);
  $("form").onsubmit = (e) => {
    e.preventDefault();
    modal.close();
    check(fn);
    text("fields", "");
  };
  modal.showModal();
}
click("cancel", () => modal.close());
modal.onclose = () => {
  text("fields", "");
  $("form").onsubmit = null;
};
function download(name: string, obj: unknown) {
  const a = document.createElement("a"),
    plain = typeof obj === "string";
  a.href = URL.createObjectURL(
    new Blob([plain ? obj : JSON.stringify(obj)], {
      type: plain ? "text/csv" : "application/json",
    }),
  );
  a.download = "ARGUS-" + name + (plain ? ".csv" : ".json");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function load(plan: boolean) {
  const file = input("file");
  file.value = "";
  const rev = generation;
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      if (f.size > (plan ? 64000 : 20000000)) throw Error("File too large.");
      const raw = await f.text();
      if (rev !== generation || page !== (plan ? "builder" : "home")) return;
      const doc = JSON.parse(raw);
      if (plan) editor.load(doc);
      else review(importReport(doc), true);
    } catch (e) {
      warn("Import rejected. " + (e as Error).message);
    } finally {
      file.value = "";
    }
  };
  file.click();
}
document.querySelectorAll<HTMLElement>("[data-go]").forEach(
  (el) =>
    (el.onclick = () => {
      s = undefined;
      go(el.dataset.go!);
    }),
);
click("loadPlan", () => load(true));
click("import", () => load(false));
click("savePlan", () => check(() => download("protocol", editor.get())));
click("preview", () =>
  check(() =>
    ask(
      "Protocol preview",
      table(
        ["Step", "Prompt", "Seconds", "Skip to"],
        editor
          .get()
          .steps.map((a) => [a.type, a.prompt, a.seconds, a.onSkip || "Next"]),
      ),
      "Done",
      () => {},
    ),
  ),
);
click("simulate", () => check(() => demo(editor.get())));
click("usePlan", () => check(() => setup(editor.get())));
click("live", () => setup());
click("practice", () => demo(preset("Practice")));
click("start", () => demo(preset("Short demo")));
function session(p: Plan) {
  generation++;
  return new Session(p, crypto.getRandomValues(new Uint32Array(1))[0]);
}
function demo(p: Plan) {
  s = session(p);
  go("console");
  s.begin(now());
  run();
}
function setup(p?: Plan) {
  go("consent");
  const plans = [preset("Standard"), preset("Practice"), preset("Short demo")];
  if (p) plans.unshift(p);
  html(
    "protocol",
    plans
      .map(
        (x, i) =>
          `<option value="${i}">${esc(x.name)} · ${x.steps.reduce((t, v) => t + v.seconds, 0)} s</option>`,
      )
      .join(""),
  );
  function choose() {
    s = session(plans[Number(value("protocol"))]);
    s.setup();
  }
  choose();
  $("protocol").onchange = choose;
  input("camera").checked = service;
  input("camera").disabled = !service;
  input("serial").disabled = !serial;
  input("words").disabled = checked("noSpeech") || !service;
  for (const id of ["words", "agree", "persist", "serial"])
    input(id).checked = false;
  input("mic").checked = true;
  input("grant").disabled = true;
  text(
    "support",
    service
      ? "Use one participant in even light."
      : "Launch Start-Argus.cmd for the camera and speech processor.",
  );
}
$("consent").onchange = (e) => {
  if (e.target !== $("agree")) input("agree").checked = false;
  input("words").disabled = checked("noSpeech") || !service || !checked("mic");
  if (input("words").disabled) input("words").checked = false;
  input("grant").disabled =
    !checked("agree") || !["mic", "camera", "serial"].some(checked);
};
click("grant", () => connect());
async function connect() {
  if (!s || !checked("agree") || document.hidden) return;
  const scope: Scope = {
    mic: checked("mic"),
    serial: checked("serial"),
    camera: checked("camera"),
    persist: checked("persist"),
    transcribe: checked("words"),
    at: new Date().toISOString(),
  };
  s.grant(scope);
  go("console");
  const c = (cap = new Capture(scope, video));
  text("status", "LIVE · Requesting access");
  text("phase", "DEVICE CHECK");
  text("task", "Connecting devices");
  text("guide", "Allow access to selected inputs.");
  text("time", "");
  text("weak", "");
  text("choices", "");
  text("deviceWarning", "");
  text("elapsed", "");
  plots("plots");
  controls(false);
  show("video", scope.camera);
  await c.open(Number(value("fps")));
  if (c !== cap || !s || !c.active) return;
  if (document.hidden) return clear();
  s.ready(c.available);
  text("status", c.available ? "LIVE · Capture active" : "Devices off");
  text("task", c.available ? "Check your signals" : "No available inputs");
  text(
    "guide",
    "Check framing, speak briefly and hold the sensor still. You can continue with available inputs.",
  );
  text("deviceWarning", c.errors.join(" · "));
  $("choices").append(
    btn("Retry setup", () => {
      const p = s!.protocol;
      clear();
      setup(p);
    }),
  );
  if (!c.available) {
    c.stop();
    return;
  }
  $("choices").append(
    btn(
      "Begin session",
      () => {
        clearInterval(timer);
        s!.begin(now());
        c.resetWindow();
        run();
      },
      "primary",
    ),
  );
  const preview: Sample[] = [];
  timer = window.setInterval(() => {
    if (c !== cap) return;
    const t = (now() - c.started) / 1000;
    preview.push(c.read(t, now()));
    if (preview.length > 200) preview.shift();
    draw("plots", preview, {}, t - 20, t, t);
    text("deviceWarning", c.errors.join(" · "));
    text(
      "weak",
      Object.entries(c.diagnostics)
        .filter(([k]) => ["camera", "mic"].includes(k))
        .map(
          ([k, d]) =>
            k +
            " · " +
            (d.frameRate ? fmt(d.frameRate) + " fps" : d.sampleRate + " Hz"),
        )
        .join("  /  "),
    );
  }, 100);
}
function controls(running: boolean) {
  for (const k of ["pause", "skip", "note", "finish", "participant"])
    show(k, running);
  text("erase", s?.source === "simulated" ? "Clear demo" : "Withdraw & clear");
}
function run() {
  plots("plots");
  controls(true);
  show("video", false);
  text("deviceWarning", "");
  text("status", cap ? "LIVE · Capture active" : "SIMULATED · Devices off");
  present();
  timer = window.setInterval(tick, 100);
}
function present() {
  if (!s) return;
  const a = s.current;
  const paused = s.state === "paused";
  text("pause", paused ? "Resume" : "Pause");
  input("skip").disabled = paused;
  input("note").disabled = paused;
  text(
    "phase",
    `${s.index + 1} / ${s.order.length} · ${a.type.toUpperCase()}${s.attempt ? " · RETRY" : ""}`,
  );
  text("task", paused ? "Session paused" : a.prompt);
  text(
    "guide",
    paused
      ? "Timing and logging paused. Live inputs stay active for preview."
      : a.type === "cue"
        ? "Remember this item for later."
        : a.options.length
          ? "Choose one response before time runs out."
          : "Follow the prompt until the timer ends.",
  );
  text("weak", "");
  text("choices", "");
  if (!paused && s.answer == null)
    for (const v of a.options)
      $("choices").append(
        btn(v, () => {
          s?.respond(v, now());
          if (s?.answer != null) answered();
        }),
      );
  if (s.answer != null && !paused) answered();
  paint();
}
function answered() {
  text("choices", "");
  text("guide", "Response recorded. Wait for the next prompt.");
  if (s?.current.type === "recognition" && s.familiarity == null) {
    text("guide", "Optional familiarity · 1 unfamiliar to 5 very familiar");
    for (let i = 1; i <= 5; i++)
      $("choices").append(
        btn(String(i), () => {
          if (s?.state === "running") {
            s.update(now());
            s.familiarity = i;
            s.mark("familiarity", String(i));
            answered();
          }
        }),
      );
  }
}
function paint() {
  if (!s) return;
  const t = s.t;
  const step = s.current;
  text("elapsed", clock(t) + " elapsed");
  text("time", clock(Math.ceil(Math.max(0, step.seconds - s.elapsed))));
  ($("progress") as HTMLProgressElement).value = Math.min(
    1,
    s.elapsed / step.seconds,
  );
  if (cap) text("deviceWarning", cap.errors.join(" · "));
  if (
    !document.body.classList.contains("focus") &&
    s.samples.length &&
    !$("annotation") &&
    s.state === "running" &&
    ["quiet", "speech"].includes(step.type) &&
    s.samples.length % 5 === 0
  ) {
    const group = s.samples.slice(s.first);
    const q = summarize(group, s.start, s.elapsed, true);
    html(
      "weak",
      keys
        .filter((k) => !s!.consented || s!.consented[definitions[k][6]])
        .map(
          (k) =>
            definitions[k][0] +
            " · " +
            fmt(q[k].valid) +
            " s / " +
            pct(q[k].coverage) +
            " " +
            esc(q[k].reason),
        )
        .join("<br>"),
    );
  }
  draw(
    "plots",
    s.samples.slice(-205),
    s.references[step.reference],
    t - 20,
    t,
    t,
    s.timeline.map((m) => m.t),
  );
}
function tick() {
  if (!s || s.state !== "running") return;
  const at = now();
  s.update(at);
  const k = s.current.type;
  if (s.source === "simulated")
    s.record(
      simulated(
        s.t,
        k === "speech",
        ["arithmetic", "challenge", "recognition"].includes(k),
      ),
    );
  else if (cap?.active) s.record(cap.read(s.t, at));
  if (cap && !cap.available) {
    s.errors.push("All devices disconnected. Restart explicitly.");
    return finish("ended");
  }
  paint();
  if (s.elapsed >= s.current.seconds - 0.00001) finish("finished");
}
function finish(reason: string) {
  if (!s) return;
  if ($("annotation")) text("weak", "");
  s.finish(now(), reason);
  if (s.state === "review") return end();
  if (s.state !== "calibration") return present();
  controls(false);
  document.body.classList.remove("focus");
  text("participant", "Participant view");
  text("choices", "");
  const weak = [...new Set(s.weak.map((k) => definitions[k][6]))].join(" + ");
  text("task", "Check calibration");
  text(
    "guide",
    "Successful references are locked. Repeat only weak measurements or continue with gaps.",
  );
  const stats = s.events.at(-1)!.stats;
  html(
    "weak",
    table(
      ["Feature", "Valid", "Coverage", "Status"],
      keys
        .filter((k) => s!.consented?.[definitions[k][6]])
        .map((k) => [
          definitions[k][0],
          fmt(stats[k].valid) + " s",
          pct(stats[k].coverage),
          stats[k].reason || "Ready",
        ]),
    ),
  );
  show("video", weak.includes("camera"));
  for (const action of ["retry", "extend", "continue", "end"] as const)
    $("choices").append(
      btn(
        {
          retry: "Retry " + weak,
          extend: "Retry + 15 s",
          continue: "Continue",
          end: "End & review",
        }[action],
        () => {
          s!.decide(now(), action);
          if (action === "end") return end();
          cap?.resetWindow();
          controls(true);
          show("video", false);
          present();
        },
        action === "retry" ? "primary" : "",
      ),
    );
}
click("moreTraces", () => {
  const all = $("liveCharts").classList.toggle("all");
  text("moreTraces", all ? "Core channels" : "All channels");
  if (s?.state === "running") paint();
});
click("pause", () => {
  if (s?.state === "running") s.pause(now());
  else if (s?.state === "paused") {
    cap?.resetWindow();
    s.resume(now());
  }
  present();
});
click("skip", () => finish("skipped"));
click("finish", () => finish("ended"));
click("erase", clear);
click("participant", () => {
  const focus = document.body.classList.toggle("focus");
  text("participant", focus ? "Operator view" : "Participant view");
  paint();
});
click("note", () => {
  const target = $("weak");
  if ($("annotation")) return;
  html(
    "weak",
    '<label>Note (no names) <input id="annotation" maxlength="100"></label>',
  );
  target.append(
    btn("Add marker", () => {
      if (s?.state === "running") {
        s.update(now());
        s.mark("note", value("annotation"));
        text("weak", "Marker added");
      }
    }),
  );
  input("annotation").focus();
});
function release() {
  generation++;
  clearInterval(timer);
  cap?.stop();
  cap = undefined;
  video.srcObject = null;
  show("video", false);
  text("participant", "Participant view");
}
function end() {
  if (!s) return;
  if (cap) {
    s.errors.push(...cap.errors);
    s.devices = {
      ...structuredClone(cap.diagnostics),
      rig: value("rig").trim(),
    };
    if (s.consented?.transcribe) {
      const paused = s.timeline.some((m) => m.action === "pause");
      const words = cap.words;
      const onsets = s.onsets;
      s.devices.speech = {
        engine: "Vosk 0.3.45 · English",
        scope:
          "Finalized segments only. Overlapping speakers cannot be separated. Filler lexicon um, uh. Pauses ≥ 500 ms.",
        droppedChunks: cap.diagnostics.droppedAudio,
        events: s.events.map((event, i) => {
          const at = onsets[i],
            end = at + 1000 * event.duration_s;
          if (paused)
            return { id: event.id, reason: "Pause interrupted timing" };
          const w = words
            .filter((v) => v.start >= at && v.end <= end)
            .map((v) => ({
              ...v,
              start: (v.start - at) / 1000,
              end: (v.end - at) / 1000,
            }));
          if (!w.length) return { id: event.id, reason: "No finalized words" };
          const span = w.at(-1)!.end - w[0].start;
          return {
            id: event.id,
            wordTimes: w,
            wordCount: w.length,
            fillers: w.filter((x) => x.filler).length,
            latency_s: w[0].start,
            rateWpm: w.length >= 3 && span >= 1 ? (60 * w.length) / span : null,
            pauses: w
              .slice(1)
              .map((v, i) => v.start - w[i].end)
              .filter((n) => n >= 0.5),
          };
        }),
      };
    }
  }
  release();
  review(s.report(), false);
}
function review(r: Report, replay: boolean) {
  go("review");
  text(
    "status",
    (replay ? "REPLAY" : "REVIEW") + " · " + r.source.toUpperCase(),
  );
  text(
    "reviewSource",
    (replay ? "IMPORTED / " : "") + r.source.toUpperCase() + " · DEVICES OFF",
  );
  const ok = r.source === "simulated" || !!r.consented?.persist;
  for (const id of ["csv", "json", "pdf", "save"]) show(id, ok);
  if (!ok) warn("Memory-only review. Saving and export were not authorized.");
  playback = new Replay(r);
}
function clear() {
  release();
  s?.withdraw();
  s = undefined;
  $("protocol").onchange = null;
  playback?.stop();
  playback = undefined;
  if (modal.open) modal.close();
  for (const id of [
    "plots",
    "task",
    "guide",
    "weak",
    "deviceWarning",
    "choices",
    "events",
    "replay",
    "summary",
    "answers",
    "details",
    "print",
    "fields",
    "reviewSource",
    "selected",
    "channels",
    "phase",
    "elapsed",
    "time",
    "pos",
    "protocol",
  ])
    text(id, "");
  for (const id of ["play", "full"]) $(id).onclick = null;
  $("channels").onchange = $("ref").onchange = null;
  $("scrub").oninput = null;
  input("agree").checked = false;
  input("rig").value = "";
  input("file").value = "";
  go("home");
}
click("clear", clear);
window.addEventListener("pagehide", clear);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (page === "history") lock();
  if (!cap || !s) return;
  if (["paused", "running", "calibration"].includes(s.state)) {
    s.errors.push("Window hidden. Capture stopped.");
    if (s.state === "calibration") {
      s.decide(now(), "end");
      end();
    } else finish("ended");
  } else clear();
});
click("json", () => {
  const r = playback!.r;
  download(r.source + "-" + Date.now(), r);
});
click("csv", () => {
  const r = playback!.r;
  download(r.source + "-" + Date.now(), csv(r, checked("compat")));
});
click("pdf", () => printView(playback!.r));
click("save", () =>
  ask(
    "Save encrypted copy",
    '<p>Use a pseudonymous code and a unique passphrase of at least 12 characters. This browser profile stores the encrypted report.</p><label>Code <input required id="code" maxlength="32"></label><label>Passphrase <input id="secret" type="password" autocomplete="new-password" required minlength="12"></label>',
    "Encrypt & save",
    () => {
      const rev = generation;
      seal(
        value("secret"),
        value("code"),
        playback!.r,
        Number(value("retention")),
        () => generation === rev,
      )
        .then(() => {
          if (rev === generation)
            warn("Encrypted copy saved in this browser profile.");
        })
        .catch(() => {
          if (rev === generation)
            warn(
              "Could not save. Check code, passphrase and local storage space.",
            );
        });
    },
  ),
);
function lock() {
  generation++;
  saved = [];
  previous = undefined;
  text("saved", "");
  text("comparison", "");
  input("password").value = "";
  input("search").value = "";
}
click("lock", lock);
$("unlock").onsubmit = async (e) => {
  e.preventDefault();
  const pass = value("password");
  lock();
  const rev = generation;
  text("saved", "Unlocking…");
  try {
    const result = await unlock(pass);
    if (rev !== generation) return;
    saved = result;
    renderSaved();
  } catch {
    warn("Storage unavailable. Use memory-only mode.");
  }
};
function renderSaved() {
  const list = saved.filter(
    (z) =>
      z.r.source === value("sourceFilter") &&
      [z.id, z.r.created, z.r.protocol.name]
        .join(" ")
        .toLowerCase()
        .includes(value("search").toLowerCase()),
  );
  text(
    "saved",
    list.length
      ? ""
      : "No matching reports unlocked. Check the passphrase and source filter.",
  );
  for (const item of list) {
    const row = document.createElement("div");
    row.className = "row";
    row.textContent =
      item.id +
      " · " +
      item.r.protocol.name +
      " · " +
      item.r.created +
      " · expires " +
      new Date(item.until).toLocaleDateString();
    row.append(
      btn("Replay", () => review(item.r, true)),
      btn("Compare", () =>
        check(() => {
          if (!previous) {
            previous = item.r;
            text("comparison", "Select another compatible session.");
            return;
          }
          const a = previous;
          previous = undefined;
          text(
            "comparison",
            "Change in signed differences · second minus first. " +
              (compare(item.r, a).join(" / ") || "No matching valid events."),
          );
        }),
      ),
      btn(
        "Delete",
        () =>
          ask(
            "Delete saved copy?",
            "This removes this encrypted report from the browser.",
            "Delete",
            () => {
              localStorage.removeItem(item.name);
              saved = saved.filter((x) => x !== item);
              previous = undefined;
              text("comparison", "");
              renderSaved();
            },
          ),
        "danger",
      ),
    );
    $("saved").append(row);
  }
}
$("search").oninput = renderSaved;
$("sourceFilter").onchange = () => {
  previous = undefined;
  text("comparison", "");
  renderSaved();
};
$("contrast").onchange = () =>
  document.body.classList.toggle("contrast", checked("contrast"));
$("motion").onchange = () =>
  document.body.classList.toggle("reduce", checked("motion"));
text(
  "diagnostics",
  (service ? "Local launcher session" : "Standalone mode") +
    " · " +
    (navigator.mediaDevices ? "Browser media API present" : "No media API") +
    " · " +
    (serial ? "Web Serial present" : "No Web Serial") +
    ". Device permissions are checked only after consent.",
);
void models().then((m) => {
  if (m)
    text(
      "modelState",
      "Face engine " +
        (m.face ? "installed" : "missing") +
        " · English model " +
        (m.english ? "installed" : "missing") +
        ". Model presence does not confirm runtime availability.",
    );
});
try {
  purge();
} catch {}
const paths = [
  "M3 6h12v12H3z M15 10l6-4v12l-6-4",
  "M3 6h18M3 12h18M3 18h18M7 3v6M16 9v6M10 15v6",
  "M3 12a9 9 0 1 1 3 7M3 5v7h7M12 7v6l4 2",
];
document
  .querySelectorAll(".icon")
  .forEach(
    (el, i) =>
      (el.innerHTML = `<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>`),
  );
let off = 0;
const ring = preset("Short demo")
  .steps.map((a, i) => {
    const n = (a.seconds * 100) / 35;
    const d = `<circle cx="115" cy="115" r="90" fill="none" stroke="${["#66dfc4", "#88baf9", "#efbd79", "#b999ed", "#7897dc", "#56b8b3"][i]}" stroke-width="8" pathLength="100" stroke-dasharray="${n - 1} 100" stroke-dashoffset="${-off}" transform="rotate(-90 115 115)"/>`;
    off += n;
    return d;
  })
  .join("");
html(
  "dial",
  `<svg viewBox="0 0 230 230" aria-label="35 seconds, six steps"><circle cx="115" cy="115" r="104" stroke="#537589" stroke-width="5" fill="none" pathLength="120" stroke-dasharray=".23 .77"/>${ring}<circle cx="115" cy="115" r="76" stroke="#355365" fill="#102437"/><g text-anchor="middle" fill="#a3c2d4" font-size="10" letter-spacing="2"><text x="115" y="85">DURATION</text><text x="115" y="131" fill="#f0fbff" font-size="40" font-weight="600" letter-spacing="-1">00:35</text><text x="115" y="156">6 STEPS</text></g></svg>`,
);
go("home");
