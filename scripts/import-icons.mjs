#!/usr/bin/env node
// Copies the file icons and their name tables from a clone of
// https://github.com/catppuccin/vscode-icons (MIT) into code-files.
// Usage: node scripts/import-icons.mjs <clone>
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

if (!process.argv[2]) { console.error("Usage: node scripts/import-icons.mjs <clone of catppuccin/vscode-icons>"); process.exit(1); }
const from = resolve(process.argv[2]), mod = fileURLToPath(new URL("../mods/code-files/", import.meta.url));
const table = name => import(pathToFileURL(join(from, "src", "defaults", `${name}.ts`)));
const { languageIds, fileExtensions, fileNames } = await table("fileIcons");
const { folderNames } = await table("folderIcons");

const icons = join(mod, "icons");
rmSync(icons, { recursive: true, force: true });
for (const flavor of ["latte", "mocha"]) {
  mkdirSync(join(icons, flavor), { recursive: true });
  for (const file of readdirSync(join(from, "icons", flavor))) if (file.endsWith(".svg")) copyFileSync(join(from, "icons", flavor, file), join(icons, flavor, file));
}
copyFileSync(join(from, "LICENSE"), join(icons, "LICENSE"));

const lower = map => Object.fromEntries(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]).sort(([a], [b]) => a < b ? -1 : 1));
const data = { fileNames, fileExtensions, languageIds, folderNames };
writeFileSync(join(mod, "icon-tables.js"), [
  "// Written by scripts/import-icons.mjs from catppuccin/vscode-icons (MIT, see icons/LICENSE). Do not edit.",
  ...Object.entries(data).map(([name, map]) => `export const ${name} = ${JSON.stringify(lower(map), null, 1)};`), "",
].join("\n"));
