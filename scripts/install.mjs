#!/usr/bin/env node
// Links the mods into the Herdr app's folder and writes a "workbench" layout:
// Herdr's main layout with its Files panel replaced by ours, and its Changes panel by a
// stack of our Changes and Log panels (see shared/panel-tabs.js).
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const block = (id, mod, props) => ({ id, type: "block", content: { mod, props } });
const REPLACE = {
  files: node => { node.content.mod = "code-files"; },
  changes: node => {
    const { props } = node.content;
    delete node.content;
    // The id stays "changes": Herdr's Changes button looks for it.
    Object.assign(node, { type: "stack", active: "changes-list", children: [block("changes-list", "code-changes", props), block("changes-log", "git-log", props)] });
  },
};
const TITLE = "Workbench (my-herdr-mods)";
const source = fileURLToPath(new URL("../mods/", import.meta.url));
const app = process.env.HERDR_APP_HOME || join(homedir(), ".config", "herdr-app");

function fail(message) { console.error(`install: ${message}`); process.exit(1); }

const main = join(app, "layouts", "main.json");
if (!existsSync(main)) fail(`${main} not found. Start the Herdr app once first.`);

mkdirSync(join(app, "mods"), { recursive: true });
for (const mod of ["code-files", "code-changes", "git-log"]) {
  const from = join(source, mod), to = join(app, "mods", mod);
  const there = lstatSync(to, { throwIfNoEntry: false });
  if (there?.isSymbolicLink() && readlinkSync(to) === from) { console.log(`ok      ${to}`); continue; }
  if (there) fail(`${to} already exists and is not ours. Move it away first.`);
  symlinkSync(from, to, "dir");
  console.log(`linked  ${to}`);
}

const layout = JSON.parse(readFileSync(main, "utf8"));
const missing = new Set(Object.keys(REPLACE));
(function walk(node) {
  const mod = node.content?.mod;
  if (missing.delete(mod)) { REPLACE[mod](node); return; }
  for (const child of node.children ?? []) walk(child);
})(layout);
if (missing.size) fail(`Herdr's main layout has no ${[...missing].join(" or ")} panel to replace.`);
layout.title = TITLE;

const out = join(app, "layouts", "workbench.json");
if (existsSync(out) && JSON.parse(readFileSync(out, "utf8")).title !== TITLE) fail(`${out} already exists and is not ours.`);
writeFileSync(out, JSON.stringify(layout, null, 2) + "\n");
console.log(`wrote   ${out}\n\nShow it with: herdr-app do layout.switch --name workbench`);
