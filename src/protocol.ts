export const types = [
  "quiet",
  "speech",
  "cue",
  "arithmetic",
  "recognition",
  "question",
  "challenge",
  "effort",
  "recovery",
] as const;
export type Kind = (typeof types)[number];
export type Ref = "quiet" | "speech";
export type Step = {
  id: string;
  type: Kind;
  prompt: string;
  seconds: number;
  options: string[];
  correct: string;
  reference: Ref;
  marker: string;
  onSkip: string;
};
export type Plan = { version: 2; name: string; steps: Step[] };
export const words = ["Harbor", "Willow", "Meadow", "Copper", "Lantern"];
export function make(type: Kind, id: string): Step {
  const defaults: Record<Kind, [string, number, string[]?, string?]> = {
    quiet: ["Rest quietly", 60],
    speech: [
      "Read aloud. “The path around the lake passes a wooden bench and a row of tall trees.”",
      15,
    ],
    cue: ["Harbor", 5],
    arithmetic: ["18 + 7 = ?", 15, ["23", "24", "25", "26"], "25"],
    recognition: ["Which word did you see?", 15, [...words], "Harbor"],
    question: [
      "Do you prefer mornings or evenings?",
      10,
      ["Mornings", "Evenings"],
    ],
    challenge: ["Which number is largest?", 8, ["27", "83", "38", "72"], "83"],
    effort: [
      "How much effort did that take? 1 is low and 5 is high.",
      10,
      ["1", "2", "3", "4", "5"],
    ],
    recovery: ["Return to quiet rest", 20],
  };
  const [prompt, seconds, options = [], correct = ""] = defaults[type];
  return {
    id,
    type,
    prompt,
    seconds,
    options,
    correct,
    reference: type === "speech" ? "speech" : "quiet",
    marker: "",
    onSkip: "",
  };
}
export function preset(name: string): Plan {
  const kinds: Kind[] =
    name === "Practice"
      ? ["quiet", "speech", "question", "challenge", "effort", "recovery"]
      : ["quiet", "speech", "cue", "arithmetic", "recognition", "recovery"];
  return {
    version: 2,
    name,
    steps: kinds.map((k, i) => {
      let s = make(k, "s" + (i + 1));
      if (name === "Short demo") s.seconds = [6, 6, 3, 7, 7, 6][i];
      return s;
    }),
  };
}
export function demand(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}
export function safe(s: unknown, max = 200): s is string {
  return (
    typeof s === "string" &&
    s.length <= max &&
    !/[<>|\\/\x00-\x1f]|javascript:|data:|\.\./i.test(s)
  );
}
function exact(o: object, keys: string[]) {
  return !!o && Object.keys(o).sort().join("|") === keys.sort().join("|");
}
export function validate(p: Plan) {
  demand(
    exact(p, ["version", "name", "steps"]) &&
      p.version === 2 &&
      safe(p.name, 50) &&
      p.name.trim() &&
      Array.isArray(p.steps) &&
      p.steps.length <= 30,
    "Use a named v2 protocol with up to 30 steps.",
  );
  demand(
    p.steps[0]?.type === "quiet" &&
      p.steps[1]?.type === "speech" &&
      p.steps.at(-1)?.type === "recovery",
    "Begin with quiet and speech. End with recovery.",
  );
  let cue = "";
  p.steps.forEach((s, i) => {
    const label = "Step " + (i + 1) + " • ";
    demand(
      exact(s, Object.keys(make("quiet", "s1"))) &&
        types.includes(s.type) &&
        safe(s.id, 24) &&
        /^[a-z][a-z0-9_-]*$/i.test(s.id) &&
        p.steps.findIndex((x) => x.id === s.id) === i,
      label + "Check type and unique ID.",
    );
    demand(
      (i < 2 || !["quiet", "speech"].includes(s.type)) &&
        (i === p.steps.length - 1 || s.type !== "recovery"),
      label + "Keep reference and recovery steps in place.",
    );
    demand(
      Number.isInteger(s.seconds) && s.seconds >= 2 && s.seconds <= 300,
      label + "Use 2 to 300 seconds.",
    );
    demand(
      safe(s.prompt) &&
        s.prompt.trim() &&
        safe(s.marker, 48) &&
        safe(s.correct, 48) &&
        ["quiet", "speech"].includes(s.reference) &&
        safe(s.onSkip, 24),
      label + "Use plain text and a valid reference.",
    );
    demand(
      !s.onSkip || (i >= 2 && p.steps.findIndex((x) => x.id === s.onSkip) > i),
      label + "Skip targets must point forward.",
    );
    const answers = [
      "arithmetic",
      "challenge",
      "recognition",
      "question",
      "effort",
    ].includes(s.type);
    demand(
      Array.isArray(s.options) &&
        s.options.length < 7 &&
        (answers ? s.options.length >= 2 : !s.options.length) &&
        s.options.every((o) => safe(o, 48) && o.trim()) &&
        new Set(s.options).size === s.options.length,
      label + "Check answer choices.",
    );
    demand(
      ["recognition", "arithmetic", "challenge"].includes(s.type)
        ? s.options.includes(s.correct)
        : !s.correct,
      label + "Check correct answer.",
    );
    if (s.type === "cue") cue = s.prompt;
    if (s.type === "recognition")
      demand(
        s.options.length >= 4 && s.correct === cue,
        label + "Match the cue and include 3–5 alternatives.",
      );
  });
  demand(duration(p) <= 1800, "Limit a protocol to 30 minutes.");
  return p;
}
export const duration = (p: Plan) => p.steps.reduce((a, b) => a + b.seconds, 0);
export function ordered(plan: Plan, seed: number): Step[] {
  const steps = structuredClone(validate(plan).steps);
  let x = seed >>> 0;
  const rnd = () =>
    (x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296;
  const initial = Math.floor(rnd() * 60);
  let block = 0;
  // Randomize the paired cue for the built-in set. Preserve authored custom pairs.
  const target = words[Math.floor(rnd() * words.length)];
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].type !== "cue" || steps[i].prompt !== words[0]) continue;
    const following = steps.slice(i + 1);
    const next = following.findIndex((s) => s.type === "cue");
    const items = following
      .slice(0, next < 0 ? following.length : next)
      .filter((s) => s.type === "recognition");
    if (
      items.length &&
      items.every((s) => s.options.join("|") === words.join("|"))
    ) {
      steps[i].prompt = target;
      for (const s of items) s.correct = target;
    }
  }
  for (const s of steps) {
    for (let i = s.options.length - 1; i > 0; i--) {
      let j = Math.floor(rnd() * (i + 1));
      [s.options[i], s.options[j]] = [s.options[j], s.options[i]];
    }
    if (s.type === "recognition") {
      const a = s.options;
      a.splice(a.indexOf(s.correct), 1);
      a.splice((initial + block++) % (a.length + 1), 0, s.correct);
    }
  }
  return steps;
}
