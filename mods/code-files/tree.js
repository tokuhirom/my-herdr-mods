import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { checking, exec, props, settings, theme, watchFolder, window } from "herdr";
import { location, openTab } from "./context.js";
import { git, repoName, topLevel } from "./git.js";
import { fileIcon, folderIcon } from "./icons.js";
import { IGNORED_ARG, parseStatus, STATUS_ARGS } from "./status.js";

const MAX_ENTRIES = 2000, POLL = 10000, ROW = 26;
const join = (dir, name) => dir.endsWith("/") ? dir + name : `${dir}/${name}`;
const same = (a, b) => a && a.cwd === b.cwd && a.on === b.on && a.space === b.space;

async function list(dir, on) {
  // -L follows links, so a link to a folder opens like one; -p marks folders with "/".
  const r = await exec("ls", ["-1ApL", "--", dir], { on });
  // A dangling link makes ls fail and still list the rest.
  if (r.code !== 0 && !r.stdout) {
    if (r.stderr) throw new Error(r.stderr.trim());
    return [];
  }
  return r.stdout.split("\n").filter(name => name && name !== ".git/" && name !== ".git").slice(0, MAX_ENTRIES)
    .map(name => name.endsWith("/") ? { name: name.slice(0, -1), dir: true } : { name, dir: false })
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

export class Tree {
  constructor(cx) {
    this.kept = new Map(); // folder -> its open folders, for coming back to it
    this.refresh(cx);
    if (!checking()) cx.timer.every(1000, cx => {
      if (window()?.active !== false && Date.now() >= this.due) this.refresh(cx);
    });
  }

  close() { this.watch?.cancel(); }

  /** Loads the current folder; `at` changes identity on every move, so late answers are dropped. */
  refresh(cx) {
    const now = location(), here = same(this.at, now) ? this.at : now;
    if (here !== this.at) {
      this.watch?.cancel();
      this.at = here;
      const key = JSON.stringify([here.on, here.cwd]);
      if (!this.kept.has(key)) this.kept.set(key, new Set());
      this.open = this.kept.get(key);
      this.entries = new Map(); this.marks = new Map(); this.ignored = new Set(); this.error = null; this.loading = false;
      if (here.cwd && !here.on && !checking()) this.follow(here, cx);
    }
    this.due = Date.now() + POLL;
    if (!here.cwd) return;
    if (this.loading) { this.again = true; return; }
    this.loading = true; this.again = false;
    cx.spawn(async cx => {
      try {
        const entries = new Map();
        for (const dir of [here.cwd, ...this.open]) {
          if (this.at !== here) return;
          try { entries.set(dir, await list(dir, here.on)); }
          catch (e) { if (dir === here.cwd) throw e; this.open.delete(dir); }
        }
        const { marks, ignored } = await this.status(here);
        if (this.at !== here) return;
        // Keep a folder opened while this was loading.
        for (const dir of this.open) if (!entries.has(dir) && this.entries.has(dir)) entries.set(dir, this.entries.get(dir));
        this.entries = entries; this.marks = marks; this.ignored = ignored; this.error = null;
      } catch (e) {
        if (this.at === here) this.error = String(e?.message ?? e);
      } finally {
        if (this.at === here) {
          this.loading = false;
          this.due = this.again ? 0 : Date.now() + POLL;
        }
        cx.notify();
      }
    });
  }

  follow(here, cx) {
    cx.spawn(async cx => {
      try {
        while (this.at === here) {
          this.watch = watchFolder(here.cwd);
          const paths = await this.watch;
          if (this.at !== here) return;
          if (paths.length) this.refresh(cx);
          await cx.sleep(500);
        }
      } catch { /* Too many folders to watch: the timer still refreshes. */ }
    });
  }

  async status({ cwd, on }) {
    const marks = new Map(), ignored = new Set(), root = await topLevel(cwd, on).catch(() => null);
    if (!root) return { marks, ignored };
    for (const { path, status } of parseStatus(await git(root, on, [...STATUS_ARGS, IGNORED_ARG]))) {
      if (status === "!") { ignored.add(join(root, path.replace(/\/$/, ""))); continue; }
      marks.set(join(root, path), status);
      // A folder holding changes gets a dot.
      for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/", i - 1)) marks.set(join(root, path.slice(0, i)), "•");
    }
    return { marks, ignored };
  }

  press(path, cx) {
    const row = this.rows.find(r => r.path === path);
    if (!row) return;
    if (!row.dir) {
      const { on } = this.at;
      openTab("code-files", JSON.stringify([on, path]), row.name, { file: path, on }, cx);
      return;
    }
    if (this.open.has(path)) {
      for (const dir of [...this.open]) if (dir === path || dir.startsWith(`${path}/`)) this.open.delete(dir);
    } else {
      this.open.add(path);
      const here = this.at;
      cx.spawn(async cx => {
        try {
          const entries = await list(path, here.on);
          if (this.at === here) this.entries.set(path, entries);
        } catch (e) {
          if (this.at === here) { this.open.delete(path); this.error = String(e?.message ?? e); }
        }
        cx.notify();
      });
    }
    cx.notify();
  }

  /** Whether git ignores the current folder itself, as inside node_modules. */
  hidden(dir) {
    for (let i = dir.length; i > 0; i = dir.lastIndexOf("/", i - 1)) if (this.ignored.has(dir.slice(0, i))) return true;
    return false;
  }

  flat(dir, depth, out, faded = this.hidden(dir)) {
    for (const entry of this.entries.get(dir) ?? []) {
      const path = join(dir, entry.name), open = entry.dir && this.open.has(path);
      const ignored = faded || this.ignored.has(path);
      out.push({ ...entry, path, depth, open, ignored });
      if (open && depth < 40) this.flat(path, depth + 1, out, ignored);
    }
    return out;
  }

  row({ name, dir, path, depth, open, ignored }, t) {
    const mark = this.marks.get(path);
    const color = mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked;
    return h_flex().w_full().h(ROW).pl(8 + depth * 14).pr(10).gap(6).items_center().rounded(6).cursor_pointer().hover(s => s.bg(t.hover))
      .child(dir ? svg(`mods/code-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
      .child(image(`mods/code-files/icons/${settings().dark ? "mocha" : "latte"}/${dir ? folderIcon(name, open) : fileIcon(name)}.svg`)
        .w(16).h(16).flex_none().opacity(ignored ? 0.45 : 1))
      .child(div().flex_1().min_w(0).truncate().when(ignored, el => el.text_color(t.dim)).when(Boolean(mark), el => el.text_color(color)).child(name))
      .when(Boolean(mark), el => el.child(div().flex_none().text_size(11).text_color(color).child(mark)));
  }

  render(cx) {
    if (!same(this.at, location())) this.refresh(cx);
    const t = theme(), bare = props()?.bare === true, { cwd } = this.at;
    const rows = cwd ? this.flat(cwd, 0, []) : [];
    this.rows = rows;
    const note = this.error ?? (!cwd ? "No folder" : rows.length ? null : this.loading ? "Loading files…" : "No files");
    return v_flex().id("code-files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.bg(t.background).border_1().border_color(t.border).rounded(10))
      .child(h_flex().h(32).flex_none().px(14).gap(8).items_center().text_size(12.5)
        .child(div().font_medium().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_color(t.dim).child(repoName(cwd))))
      .when(Boolean(note), el => el.child(div().flex_none().px(14).py(8).text_size(12).text_color(this.error ? t.ansi1 : t.dim).child(note)))
      .child(div().flex_1().min_h(0).px(6).relative()
        .child(v_virtual_list("code-files-tree", rows.length, ROW, i => rows[i].path,
          range => rows.slice(range.start, range.end).map(row => this.row(row, t)))
          .on_item_click((path, cx) => this.press(path, cx)).size_full())
        .child(Scrollbar.vertical("code-files-tree").absolute().inset_0()));
  }
}
