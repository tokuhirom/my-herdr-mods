import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { App, at, sleep, until } from "./app.mjs";

// Longer than the editor's own check for changes on disk.
const POLLED = 3000;

let app;
before(async () => { app = await App.start(); });
after(() => app?.stop());
const e2e = (name, body) => test(name, t => app.test(body)(t));

e2e("edits and saves a file", async () => {
  const p = await app.project({ "a.txt": "one\n" });
  await app.openFile(0, "a.txt");
  app.type("X");
  await until("the draft", () => app.drafts().includes("Xone\n"));
  assert.equal(p.read("a.txt"), "one\n", "typing alone must not write the file");
  app.key("ctrl+s");
  await until("the save", () => p.read("a.txt") === "Xone\n");
  await until("the draft to go", () => !app.drafts().includes("Xone\n"));
});

e2e("shows a change on disk when nothing is unsaved", async () => {
  const p = await app.project({ "a.txt": "old\n" });
  await app.openFile(0, "a.txt");
  p.write("a.txt", "new\n");
  await sleep(POLLED);
  app.key("ctrl+Home"); app.type("X"); app.key("ctrl+s");
  await until("the save", () => p.read("a.txt") === "Xnew\n");
});

e2e("does not overwrite another program's change without asking", async () => {
  const p = await app.project({ "a.txt": "mine\n" });
  await app.openFile(0, "a.txt");
  app.type("X");
  await until("the draft", () => app.drafts().includes("Xmine\n"));
  p.write("a.txt", "theirs\n");
  // At once, before the editor has noticed, and again once it has.
  app.key("ctrl+s");
  await sleep(POLLED);
  assert.equal(p.read("a.txt"), "theirs\n");
  app.key("ctrl+s");
  await sleep(700);
  assert.equal(p.read("a.txt"), "theirs\n");
  app.click(at.overwrite);
  await until("Overwrite", () => p.read("a.txt") === "Xmine\n");
});

e2e("a restored draft still conflicts with a newer file", async () => {
  const p = await app.project({ "a.txt": "base\n" });
  await app.openFile(0, "a.txt");
  app.type("X");
  await until("the draft", () => app.drafts().includes("Xbase\n"));
  app.do("tab.close", { confirmed: true });
  p.write("a.txt", "theirs\n");
  await app.openFile(0, "a.txt");
  app.key("ctrl+s");
  await sleep(1000);
  assert.equal(p.read("a.txt"), "theirs\n");
  assert.ok(app.drafts().includes("Xbase\n"), "the draft must be kept");
});

e2e("keeps unsaved text when the app restarts", async () => {
  const p = await app.project({ "a.txt": "text\n" });
  await app.openFile(0, "a.txt");
  app.type("X");
  await until("the draft", () => app.drafts().includes("Xtext\n"));
  await app.restart();
  assert.equal(app.activeTab(), "a.txt");
  app.key("ctrl+s");
  await until("the save", () => p.read("a.txt") === "Xtext\n");
});

e2e("typing goes to the editor that is shown", async () => {
  await app.project({ "a.txt": "a\n", "b.txt": "b\n" });
  await app.openFile(0, "a.txt");
  await app.openFile(1, "b.txt");
  app.type("B");
  await until("b's draft", () => app.drafts().includes("Bb\n"));
  await app.openFile(0, "a.txt");
  app.type("A");
  await until("a's draft", () => app.drafts().includes("Aa\n"));
  assert.ok(app.drafts().includes("Bb\n"), "b must not have changed");
  assert.equal(app.tabs().filter(t => t.name === "a.txt").length, 1, "a.txt must go back to its tab");
});
