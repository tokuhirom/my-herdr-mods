import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ago, logArgs, parseLog } from "../mods/git-log/log.js";
import { fileIcon, folderIcon } from "../mods/code-files/icons.js";
import * as tables from "../mods/code-files/icon-tables.js";
import { imageCommand, previewParts, resolveTarget } from "../mods/code-files/markdown.js";
import { imageLink, isMarkdown, pasteCommand, pasteResult } from "../mods/code-files/paste-image.js";
import { indentOf, languageOf, toDisk, toEditor } from "../mods/code-files/text.js";
import { addedFile, DIFF_ARGS, flatten, parseDiff } from "../shared/diff.js";
import { IGNORED_ARG, parseNumstat, parseStatus, STATUS_ARGS } from "../shared/status.js";

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "my-herdr-mods-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (...args) => execFileSync("git", ["-c", "core.quotePath=false", "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: dir, env, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  return { git, dir, write: (name, text) => writeFileSync(join(dir, name), text) };
}

test("parses real git output for edits, odd names, deletions and binaries", t => {
  const { git, dir, write } = repo(t);
  write("a.sql", "-- old comment\nselect 1;\n");
  write("with space.txt", "one\n");
  write("日本語.txt", "x\n");
  write('quo"te.txt', "q\n");
  write("bin", Buffer.from([0, 1, 2]));
  git("add", "-A"); git("commit", "-qm", "first");
  write("a.sql", "++ new\nselect 1;\n");
  write("with space.txt", "two");
  write('quo"te.txt', "r\n");
  write("bin", Buffer.from([0, 9, 9]));
  rmSync(join(dir, "日本語.txt"));
  write("new.txt", "n\n");

  const files = new Map(parseDiff(git("diff", "HEAD", ...DIFF_ARGS)).map(f => [f.path, f]));
  assert.deepEqual([...files.keys()].sort(), ["a.sql", "bin", 'quo"te.txt', "with space.txt", "日本語.txt"].sort());
  // "--- old comment" and "+++ new" are content here, not file headers.
  assert.deepEqual(files.get("a.sql").rows.slice(1).map(r => [r.kind, r.old, r.next, r.text]),
    [["-", 1, undefined, "-- old comment"], ["+", undefined, 1, "++ new"], [" ", 2, 2, "select 1;"]]);
  assert.equal(files.get("日本語.txt").status, "D");
  assert.equal(files.get("bin").rows.at(-1).text, "Binary file");
  assert.equal(files.get("with space.txt").rows.at(-1).text, "No newline at end of file");

  const status = new Map(parseStatus(git(...STATUS_ARGS)).map(f => [f.path, f]));
  assert.deepEqual(status.get("new.txt"), { path: "new.txt", status: "A", untracked: true });
  assert.equal(status.get("日本語.txt").status, "D");
  assert.deepEqual(parseNumstat(git("diff", "HEAD", "--numstat", "-z", "--no-renames")).get("a.sql"), { add: 1, del: 1 });
});

test("renames keep both names", t => {
  const { git, dir, write } = repo(t);
  write("before.txt", "a\nb\nc\n");
  git("add", "-A"); git("commit", "-qm", "first");
  renameSync(join(dir, "before.txt"), join(dir, "after.txt"));
  git("add", "-A");
  const [file] = parseDiff(git("diff", "--cached", "-M", ...DIFF_ARGS));
  assert.deepEqual([file.status, file.from, file.path], ["R", "before.txt", "after.txt"]);
});

test("flatten points at each file's header row", () => {
  const { rows, starts } = flatten([addedFile("a", "1\n2\n"), addedFile("b", null), addedFile("empty", "")]);
  for (const [path, at] of starts) assert.equal(rows[at].file.path, path);
  assert.equal(starts.get("b"), 4);
});

test("parses the log, with refs, merges and empty messages", t => {
  const { git } = repo(t);
  git("commit", "-q", "--allow-empty", "-m", "first");
  git("checkout", "-qb", "topic"); git("commit", "-q", "--allow-empty", "-m", "topic\n\nbody");
  git("checkout", "-q", "main"); git("commit", "-q", "--allow-empty", "--allow-empty-message", "-m", "");
  git("merge", "-q", "--no-edit", "topic");
  const log = parseLog(git(...logArgs(10, true)));
  assert.equal(log.length, 4);
  assert.equal(log[0].parents.length, 2);
  assert.deepEqual(log[0].refs, ["HEAD -> main"]);
  assert.ok(log.some(c => c.subject === ""));
  assert.equal(parseLog(git(...logArgs(2, false))).length, 2);
  assert.equal(ago(0, 3 * 3600 * 1000), "3h");
});

test("line endings survive a round trip, and mixed ones are flagged", () => {
  for (const text of ["", "a\nb\n", "a\r\nb\r\n", "a\r\nb"]) {
    const { shown, crlf, mixed } = toEditor(text);
    assert.equal(mixed, false);
    assert.ok(!shown.includes("\r"));
    assert.equal(toDisk(shown, crlf), text);
  }
  for (const text of ["a\r\nb\n", "a\rb"]) assert.equal(toEditor(text).mixed, true);
});

test("detects language and indent", () => {
  assert.equal(languageOf("/x/a.tsx"), "js");
  assert.equal(languageOf("/x/.gitignore"), "txt");
  assert.deepEqual(indentOf("a:\n\tb\n\tc\n"), { tabSize: 4, hardTabs: true });
  assert.deepEqual(indentOf("a\n    b\n        c\n"), { tabSize: 4, hardTabs: false });
  assert.deepEqual(indentOf("a\n"), { tabSize: 2, hardTabs: false });
});

test("a pasted image gets a free name and never replaces a file", { skip: process.platform !== "linux" }, t => {
  const dir = mkdtempSync(join(tmpdir(), "my-herdr-mods-")), bin = join(dir, "bin"), docs = join(dir, "it's docs");
  t.after(() => rmSync(dir, { recursive: true }));
  mkdirSync(bin); mkdirSync(docs);
  // Stands in for the clipboard.
  writeFileSync(join(bin, "xclip"), '#!/bin/sh\ncase "$*" in *TARGETS*) echo "$TYPES";; *) printf "\\000PNG";; esac\n');
  chmodSync(join(bin, "xclip"), 0o755);
  const paste = types => {
    const [command, args] = pasteCommand(docs);
    const r = spawnSync(command, args, { encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, TMPDIR: dir, TYPES: types } });
    return pasteResult({ code: r.status, stdout: r.stdout, stderr: r.stderr });
  };
  writeFileSync(join(docs, "image.png"), "mine");
  assert.equal(paste("image/png"), "image-1.png");
  assert.equal(paste("image/png"), "image-2.png");
  assert.equal(paste("image/jpeg"), "image.jpg");
  assert.equal(paste("text/html"), null);
  assert.equal(readFileSync(join(docs, "image.png"), "utf8"), "mine");
  assert.equal(readFileSync(join(docs, "image-1.png"), "latin1"), "\0PNG");
  assert.deepEqual(readdirSync(dir).sort(), ["bin", "it's docs"]);
  assert.throws(() => pasteResult({ code: 1, stdout: "", stderr: "no" }), /no/);
});

test("links to the image from Markdown only", () => {
  const { text, start, end } = imageLink("image.png");
  assert.equal(text, "![alt text](image.png)");
  assert.equal(text.slice(start, end), "alt text");
  assert.ok(isMarkdown("/a/README.md") && isMarkdown("/a/b.MDX") && !isMarkdown("/a/md.js"));
});

test("ignored files and folders are listed once each", t => {
  const { git, dir, write } = repo(t);
  write(".gitignore", "node_modules/\n*.log\n");
  mkdirSync(join(dir, "node_modules/a"), { recursive: true }); mkdirSync(join(dir, "src"));
  write("node_modules/a/index.js", ""); write("src/debug.log", ""); write("src/new.js", "");
  const ignored = parseStatus(git(...STATUS_ARGS, IGNORED_ARG)).filter(f => f.status === "!").map(f => f.path);
  assert.deepEqual(ignored.sort(), ["node_modules/", "src/debug.log"]);
  assert.ok(parseStatus(git(...STATUS_ARGS)).every(f => f.status !== "!"));
});

test("picks an icon by name, then by the longest extension", () => {
  assert.equal(fileIcon("package.json"), "package-json");
  assert.equal(fileIcon("a.JS"), "javascript");
  assert.notEqual(fileIcon("a.test.ts"), fileIcon("a.ts"));
  assert.equal(fileIcon("constructor"), "_file");
  assert.equal(folderIcon("src", true), "folder_src_open");
  assert.equal(folderIcon("toString", false), "_folder");
  for (const ext of ["md", "py", "rb", "go", "rs", "sh", "pl", "raku", "yml", "html", "css", "java", "tf", "txt", "tsx", "c", "cpp"]) {
    assert.notEqual(fileIcon(`a.${ext}`), "_file", ext);
  }
});

test("every icon in the tables exists for light and dark themes", () => {
  const files = ["_file", ...[tables.fileNames, tables.fileExtensions, tables.languageIds].flatMap(Object.values)];
  const folders = ["_folder", ...Object.values(tables.folderNames)].flatMap(name => [name, `${name}_open`]);
  for (const name of new Set([...files, ...folders])) for (const flavor of ["latte", "mocha"]) {
    assert.ok(existsSync(new URL(`../mods/code-files/icons/${flavor}/${name}.svg`, import.meta.url)), `${flavor}/${name}`);
  }
});

test("previewParts splits at images on their own line", () => {
  assert.deepEqual(previewParts("# T\n\n![a](image.png)\n\nend ![b](<my b.png>) `![c](c.png)`"), [
    { text: "# T\n" }, { image: "image.png", alt: "a" }, { text: "\nend [b](<my b.png>) `![c](c.png)`" },
  ]);
  assert.deepEqual(previewParts('![](a(1).png "title")'), [{ image: "a(1).png", alt: "" }]);
  assert.deepEqual(previewParts("[![CI](https://x/b.svg)](https://x)"), [{ text: "[CI](https://x)" }]);
});

test("previewParts leaves code alone and gives every part the link definitions", () => {
  const code = "```md\n![a](a.png)\n```";
  assert.deepEqual(previewParts(code), [{ text: code }]);
  assert.deepEqual(previewParts("[x]\n![a](a.png)\n[x]: https://x").map(p => p.text?.includes("[x]: https://x")), [true, undefined, true]);
  assert.deepEqual(previewParts("---\na: 1\n---\nhi"), [{ text: "```yaml\na: 1\n```\nhi" }]);
});

test("resolveTarget finds files and refuses other schemes", () => {
  assert.deepEqual(resolveTarget("https://x/y#z", "/d"), { url: "https://x/y#z" });
  assert.deepEqual(resolveTarget("../my%20a.md#top", "/d/e"), { path: "/d/my a.md" });
  assert.deepEqual(resolveTarget("/abs.md", "/d"), { path: "/abs.md" });
  for (const target of ["#top", "javascript:x", "file:///etc/passwd", "//host/x", ""]) assert.equal(resolveTarget(target, "/d"), null);
});

test("imageCommand links images under a name that follows their content", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-")), links = join(dir, "links"), a = join(dir, "it's a.PNG");
  const run = (...paths) => { const [cmd, args] = imageCommand(links, paths); return execFileSync(cmd, args, { encoding: "utf8" }).split("\n").slice(0, -1); };
  try {
    writeFileSync(a, "one"); writeFileSync(join(dir, "b.txt"), "text");
    const [first, text, missing] = run(a, join(dir, "b.txt"), join(dir, "none.png"));
    assert.equal(readFileSync(join(links, first), "utf8"), "one");
    assert.deepEqual([text, missing], ["", ""]);
    writeFileSync(a, "two");
    assert.notEqual(run(a)[0], first);
  } finally { rmSync(dir, { recursive: true }); }
});
