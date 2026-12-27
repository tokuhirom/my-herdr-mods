// Starts a Herdr app of its own on a virtual display and drives it with real clicks and keys.
// It shares nothing with the person's Herdr: own HOME, runtime dir, herdr-core and X server.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const failures = join(repo, "e2e", "failures");
const ICDS = "/usr/share/vulkan/icd.d";

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Polls `probe` until it returns something truthy. */
export async function until(what, probe, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

function requirements() {
  const missing = ["herdr-app", "hc", "Xvfb", "xdotool", "git"].filter(bin => spawnSync("which", [bin]).status !== 0);
  const icd = existsSync(ICDS) && readdirSync(ICDS).find(name => /^lvp_icd.*\.json$/.test(name));
  if (!icd) missing.push("lavapipe (Mesa's software Vulkan driver)");
  if (missing.length) throw new Error(`the e2e tests need: ${missing.join(", ")}`);
  return join(ICDS, icd);
}

/** Where things are in the default 1280x820 window with the side panel open. */
export const at = {
  files: [1147, 28], changes: [1220, 28],
  row: i => [990, 92 + 26 * i],
  changesTab: [945, 63], logTab: [1004, 63], commit: i => [1000, 97 + 44 * i],
  message: [1040, 788],
  overwrite: [850, 129],
  preview: [860, 95], previewText: [305, 138],
  welcomeClose: [945, 137],
};

export class App {
  static async start() {
    const app = new App();
    try { await app.boot(); } catch (e) { await app.stop(); throw e; }
    return app;
  }

  async boot() {
    const icd = requirements();
    // Socket paths have a length limit, so this stays directly under the temp folder.
    this.dir = mkdtempSync(join(tmpdir(), "herdr-e2e-"));
    this.home = join(this.dir, "home");
    this.appHome = join(this.home, ".config", "herdr-app");
    const run = join(this.dir, "run");
    mkdirSync(this.home); mkdirSync(run, { mode: 0o700 });
    writeFileSync(join(this.home, ".gitconfig"), "[user]\n\tname = Alice\n\temail = alice@example.com\n[init]\n\tdefaultBranch = main\n");
    this.onExit = () => this.kill();
    process.once("exit", this.onExit);
    // Built from nothing: an inherited HERDR_* or XDG_* could reach the person's own Herdr.
    this.env = {
      PATH: process.env.PATH, LANG: "C.UTF-8", SHELL: "/bin/bash", HOME: this.home, XDG_RUNTIME_DIR: run,
      XDG_CONFIG_HOME: join(this.home, ".config"), XDG_DATA_HOME: join(this.home, ".local/share"),
      XDG_STATE_HOME: join(this.home, ".local/state"), XDG_CACHE_HOME: join(this.home, ".cache"),
      HERDR_APP_HOME: this.appHome, HERDR_APP_NO_UPDATE: "1", HERDR_TELEMETRY: "0", DO_NOT_TRACK: "1",
      VK_ICD_FILENAMES: icd,
    };
    await this.display();
    await this.launch();
    this.exec(process.execPath, join(repo, "scripts", "install.mjs"));
    // `overlay.close` leaves the welcome open, and it covers the main area.
    this.click(at.welcomeClose);
    await until("the welcome to close", () => !this.status().overlays.includes("frame-welcome"));
  }

  /** Lets Xvfb choose a free display, so nothing else's is used. */
  async display() {
    this.xvfb = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1500x950x24", "-nolisten", "tcp"], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
    let number = "";
    this.xvfb.stdio[3].on("data", data => { number += data; });
    await until("Xvfb", () => number.endsWith("\n"));
    this.env.DISPLAY = `:${number.trim()}`;
  }

  async launch() {
    const log = openSync(join(this.dir, "app.log"), "a");
    this.process = spawn("herdr-app", [], { cwd: this.home, env: this.env, stdio: ["ignore", log, log] });
    await until("the app", () => spawnSync("herdr-app", ["status"], { env: this.env }).status === 0, 30000);
    const id = await until("the window", () => spawnSync("xdotool", ["search", "--name", "Herdr"], { env: this.env, encoding: "utf8" }).stdout.trim().split("\n").pop());
    const size = this.exec("xdotool", "getwindowgeometry", "--shell", id);
    const [x, y, width, height] = ["X", "Y", "WIDTH", "HEIGHT"].map(key => Number(size.match(new RegExp(`^${key}=(.*)$`, "m"))[1]));
    if (width !== 1280 || height !== 820) throw new Error(`the window is ${width}x${height}; the positions in e2e/app.mjs are for 1280x820`);
    this.origin = [x, y];
    // Without a window manager nothing else makes the window active.
    this.exec("xdotool", "windowfocus", "--sync", id);
  }

  async quit() {
    const { process: app } = this;
    if (!app || app.exitCode !== null || app.signalCode) return;
    const gone = new Promise(resolve => app.once("exit", resolve));
    app.kill();
    await gone;
  }

  async restart() { await this.quit(); await this.launch(); await sleep(1500); }

  /** For when the test process ends without `stop`. */
  kill() {
    this.process?.kill();
    if (this.env) spawnSync("hc", ["server", "stop"], { env: this.env, timeout: 5000 });
    this.xvfb?.kill();
  }

  async stop() {
    await this.quit();
    this.kill();
    if (this.onExit) process.off("exit", this.onExit);
    if (this.dir) rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  exec(file, ...args) { return execFileSync(file, args, { env: this.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
  do(command, args = {}) { return JSON.parse(this.exec("herdr-app", "do", command, JSON.stringify(args))); }
  status() { return JSON.parse(this.exec("herdr-app", "status")); }
  tabs() { return JSON.parse(this.exec("herdr-app", "ls")).spaces.find(s => s.active)?.tabs ?? []; }
  activeTab() { return this.tabs().find(t => t.active)?.name; }
  /** What the mods share, such as the selected commit. The app writes it to disk a moment later. */
  shared(key) { return this.json(join(this.appHome, "shared.json"))?.[key]; }
  json(path) { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } }
  /** The unsaved text of every open or closed editor. */
  drafts() {
    const dir = join(this.appHome, "data", "code-files");
    if (!existsSync(dir)) return [];
    return readdirSync(dir).map(name => this.json(join(dir, name))?.draft).filter(Boolean).map(draft => JSON.parse(draft).text);
  }

  click([x, y]) { this.exec("xdotool", "mousemove", String(this.origin[0] + x), String(this.origin[1] + y), "click", "1"); }
  key(...keys) { this.exec("xdotool", "key", "--delay", "40", ...keys); }
  type(text) { this.exec("xdotool", "type", "--delay", "30", text); }

  /** A new repository with `files` committed and then changed by `more`, shown in a space of its own with the panel open. */
  async project(files, panel = "files", more = () => {}) {
    if (this.space) {
      this.do("space.close", { id: this.space, confirmed: true });
      // Its "Unsaved changes kept" message covers the bottom of the panel.
      await sleep(300);
      if (this.status().overlays.includes("toast")) this.do("overlay.close", { id: "toast" });
    }
    this.count = (this.count ?? 0) + 1;
    const name = `project-${this.count}`, root = join(this.home, name);
    mkdirSync(root);
    const git = (...args) => this.exec("git", "-C", root, ...args);
    const project = {
      root, git,
      read: path => readFileSync(join(root, path), "utf8"),
      write: (path, text) => writeFileSync(join(root, path), text),
      commit: message => { git("add", "-A"); git("commit", "-q", "-m", message); },
    };
    git("init", "-q");
    for (const [path, text] of Object.entries(files)) project.write(path, text);
    project.commit("Start");
    more(project);
    this.space = this.do("space.new", { folder: root, name }).space;
    this.do("layout.switch", { name: "workbench" });
    // Herdr remembers per space whether the panel is open, and may close it again just after the switch.
    const open = () => this.json(join(this.appHome, "layouts", ".state", "workbench.json"))?.nodes?.panel?.hidden === false;
    await until("the side panel", async () => {
      this.do("layout.show", { id: "panel" });
      await sleep(800);
      return open();
    });
    this.do("layout.select", { stack: "panel-body", child: panel });
    if (panel === "changes") this.do("layout.select", { stack: "changes", child: "changes-list" });
    await sleep(1200);
    return project;
  }

  /** Clicks a row of the file tree and waits for its editor to have the keyboard. */
  async openFile(row, name) {
    this.click(at.row(row));
    await until(`the ${name} tab`, () => this.activeTab() === name);
    await sleep(700);
  }

  /** Wraps a test: no mod may report an error, and a failure leaves a screenshot. */
  test(body) {
    return async t => {
      try {
        await body(t);
        const { errors } = this.status();
        if (errors.length) throw new Error(`the app reports errors: ${JSON.stringify(errors)}`);
      } catch (e) {
        mkdirSync(failures, { recursive: true });
        const shot = join(failures, `${t.name.replace(/\W+/g, "-")}.png`);
        if (spawnSync("herdr-app", ["shot", shot], { env: this.env }).status === 0) t.diagnostic(`screenshot: ${shot}`);
        throw e;
      }
    };
  }
}
