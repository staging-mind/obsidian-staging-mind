import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const pluginFolder = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.argv[2] === "production";

const OBSIDIAN_PROVIDED_MODULES = [
  "obsidian",
  "electron",
  "@codemirror/autocomplete",
  "@codemirror/collab",
  "@codemirror/commands",
  "@codemirror/language",
  "@codemirror/lint",
  "@codemirror/search",
  "@codemirror/state",
  "@codemirror/view",
  "@lezer/common",
  "@lezer/highlight",
  "@lezer/lr",
];

const context = await esbuild.context({
  entryPoints: [path.join(pluginFolder, "src", "main.ts")],
  bundle: true,
  external: OBSIDIAN_PROVIDED_MODULES,
  alias: { "@stagingmind/domain": path.join(pluginFolder, "src", "vendor", "domain") },
  format: "cjs",
  platform: "browser",
  target: "es2022",
  logLevel: "info",
  sourcemap: isProduction ? false : "inline",
  treeShaking: true,
  outfile: path.join(pluginFolder, "main.js"),
});

if (isProduction) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
