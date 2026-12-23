import {
  make,
  validate,
  types,
  preset,
  duration,
  type Kind,
  type Plan,
  type Step,
} from "./protocol.ts";
import { esc } from "./reports.ts";
import { $, input, text, html, value, click, clock, btn } from "./view.ts";
export function builder() {
  let plan = preset("Standard");
  const estimate = () =>
    text(
      "estimate",
      clock(duration(plan)) + " maximum · " + plan.steps.length + " steps",
    );
  function render() {
    input("planName").value = plan.name;
    text("editor", "");
    plan.steps.forEach((s, i) => {
      const row = document.createElement("article");
      row.className = "edit";
      const pinned = ["quiet", "speech", "recovery"].includes(s.type);
      const option = (v: string, cur: string) =>
        `<option ${v === cur ? "selected" : ""}>${esc(v)}</option>`;
      row.innerHTML = `<div class="row"><strong>${i + 1} · ${s.type}</strong><input class="prompt" aria-label="Prompt ${i + 1}" data-k="prompt" maxlength="200" value="${esc(s.prompt)}"><label>Seconds<input data-k="seconds" type="number" min="2" max="300" value="${s.seconds}"></label></div>
 <details ${s.options.length ? "open" : ""}><summary>Choices & rules · ${esc(s.id)}</summary><div class="row">
 ${s.options.length ? ' <label>Choices (use |)<input data-k="options" value="' + esc(s.options.join("|")) + '"></label>' : ""}
 ${s.correct ? '<label>Correct<input data-k="correct" value="' + esc(s.correct) + '"></label>' : ""}
 <label>Marker<input data-k="marker" maxlength="48" value="${esc(s.marker)}"></label>
 ${
   pinned
     ? ""
     : `<label>Baseline<select data-k="reference">${["quiet", "speech"].map((v) => option(v, s.reference)).join("")}</select></label><label>On skip<select data-k="onSkip"><option value="">Next</option>${plan.steps
         .slice(i + 1)
         .map((t) => option(t.id, s.onSkip))
         .join("")}</select></label>`
 }</div></details>`;
      row.querySelectorAll<HTMLInputElement>("[data-k]").forEach(
        (el) =>
          (el.oninput = () => {
            const key = el.dataset.k!;
            Object.assign(s, {
              [key]:
                key === "seconds"
                  ? Number(el.value)
                  : key === "options"
                    ? el.value.split("|").map((x) => x.trim())
                    : el.value,
            });
            estimate();
          }),
      );
      if (!pinned) {
        const controls = document.createElement("div");
        controls.className = "row";
        const move = (j: number) => {
          plan.steps.splice(i, 1);
          plan.steps.splice(j, 0, s);
          render();
        };
        if (i > 2) controls.append(btn("↑ Move up", () => move(i - 1)));
        if (i < plan.steps.length - 2)
          controls.append(btn("↓ Move down", () => move(i + 1)));
        controls.append(
          btn("Duplicate", () => {
            plan.steps.splice(i + 1, 0, { ...structuredClone(s), id: newId() });
            render();
          }),
          btn("Remove", () => {
            plan.steps.splice(i, 1);
            for (const q of plan.steps) if (q.onSkip === s.id) q.onSkip = "";
            render();
          }),
        );
        row.append(controls);
      }
      $("editor").append(row);
    });
    estimate();
  }
  function newId() {
    return "s" + crypto.getRandomValues(new Uint32Array(1))[0];
  }
  html(
    "kind",
    types
      .slice(2, -1)
      .map((s) => "<option>" + s + "</option>")
      .join(""),
  );
  click("add", () => {
    plan.steps.splice(-1, 0, make(value("kind") as Kind, newId()));
    render();
  });
  $("templates").onchange = () => {
    plan = preset(value("templates"));
    render();
  };
  input("planName").oninput = () => (plan.name = value("planName"));
  render();
  return {
    get: () => validate(plan),
    load: (p: Plan) => {
      plan = validate(p);
      input("templates").value = "";
      render();
    },
  };
}
