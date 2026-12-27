import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { App, at, sleep, until } from "./app.mjs";

let app;
before(async () => { app = await App.start(); });
after(() => app?.stop());
const e2e = (name, body) => test(name, t => app.test(body)(t));

e2e("the list of changes follows the working tree, and commits it", async () => {
  const p = await app.project({ "m.txt": "m\n" }, "changes");
  p.write("m.txt", "changed\n");
  await sleep(2000);
  app.click(at.row(0));
  await until("the diff of m.txt", () => app.shared("code-changes.target")?.path === "m.txt");
  assert.equal(app.activeTab(), "Diff");
  // The second row exists only once the list has picked up the new file.
  p.write("a.txt", "new\n");
  await sleep(2000);
  app.click(at.row(1));
  await until("the diff of a.txt", () => app.shared("code-changes.target")?.path === "a.txt");

  app.click(at.message);
  app.type("Second commit"); app.key("Return");
  await until("the commit", () => p.git("log", "-1", "--format=%s").trim() === "Second commit");
  assert.equal(p.git("status", "--porcelain"), "");
});

e2e("the log shows commits in one tab and follows the keyboard", async () => {
  const p = await app.project({ "a.txt": "1\n" }, "changes", p => {
    for (const n of ["2", "3"]) { p.write("a.txt", `${n}\n`); p.commit(`Commit ${n}`); }
  });
  const [third, second] = p.git("log", "--format=%H").trim().split("\n");
  const selected = () => Object.entries(app.shared("git-log.selected") ?? {}).find(([key]) => key.includes(p.root))?.[1];
  app.click(at.logTab);
  await sleep(1500);
  app.click(at.commit(0));
  await until("the newest commit", () => selected() === third);
  await until("the Commit tab", () => app.activeTab() === "Commit");
  await sleep(500);
  app.key("j");
  await until("the commit before it", () => selected() === second);
  assert.equal(app.tabs().filter(t => t.name === "Commit").length, 1);
});
