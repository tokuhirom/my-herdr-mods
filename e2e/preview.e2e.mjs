import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { App, at, sleep, until } from "./app.mjs";

let app;
before(async () => { app = await App.start(); });
after(() => app?.stop());
const e2e = (name, body) => test(name, t => app.test(body)(t));

e2e("the preview shows unsaved text and its images, and follows links", async () => {
  await app.project({ "a.md": "[docs](sub.md)\n\n![x](image.png)\n", "image.png": "not really an image", "sub.md": "# Sub\n" });
  await app.openFile(0, "a.md");
  const images = join(app.appHome, "data", "code-files-preview");
  const shown = () => existsSync(images) ? readdirSync(images).map(name => readFileSync(join(images, name), "utf8")) : [];
  assert.deepEqual(shown(), []);
  app.click(at.preview);
  await until("the image", () => shown().includes("not really an image"));
  await sleep(500);
  app.click(at.previewText);
  await until("the linked file", () => app.activeTab() === "sub.md");
});

e2e("the preview takes no typing, saves, and gives the keyboard back", async () => {
  const p = await app.project({ "a.md": "text\n" });
  await app.openFile(0, "a.md");
  app.type("X");
  await until("the draft", () => app.drafts().includes("Xtext\n"));
  app.key("ctrl+shift+v");
  await sleep(500);
  app.type("Y"); app.key("ctrl+s");
  await until("the save", () => p.read("a.md") === "Xtext\n");
  app.key("ctrl+shift+v");
  await sleep(500);
  app.type("Z");
  await until("the new draft", () => app.drafts().includes("XZtext\n"));
});
