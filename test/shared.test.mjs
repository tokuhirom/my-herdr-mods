import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { USES } from "../scripts/shared-files.mjs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

for (const [mod, files] of Object.entries(USES)) {
  for (const file of files) {
    test(`mods/${mod}/${file} matches shared/${file}`, () => {
      assert.equal(read(`mods/${mod}/${file}`), read(`shared/${file}`), "run: node scripts/sync-shared.mjs");
    });
  }
}
