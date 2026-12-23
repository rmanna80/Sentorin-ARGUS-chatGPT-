import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const read = (p) => readFileSync("src/" + p, "utf8");
const code = await build({
  entryPoints: ["src/ui.ts"],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
  charset: "utf8",
});
writeFileSync(
  "Argus.html",
  read("index.html")
    .replace("/*style*/", () => read("style.css"))
    .replace("/*app*/", () => code.outputFiles[0].text),
);
