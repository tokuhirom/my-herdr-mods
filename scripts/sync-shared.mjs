#!/usr/bin/env node
// Herdr refuses imports from outside a mod's folder, so each mod carries copies of shared/.
import { copyFileSync } from "node:fs";
import { USES } from "./shared-files.mjs";

const root = new URL("../", import.meta.url);
for (const [mod, files] of Object.entries(USES)) {
  for (const file of files) copyFileSync(new URL(`shared/${file}`, root), new URL(`mods/${mod}/${file}`, root));
}
