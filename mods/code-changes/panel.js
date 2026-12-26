import { div } from "gpui-kit";
import { h_flex, Input, InputState, Scrollbar, v_flex, v_virtual_list } from "gpui-base";
import { checking, notify, props, setShared, shared, theme, watchFolder, window } from "herdr";
import { location, openTab } from "./context.js";
import { statusColor } from "./diff-view.js";
import { repoName, topLevel } from "./git.js";
import { changes, commitAll } from "./repo.js";

const POLL = 10000, ROW = 26;
const same = (a, b) => a && a.cwd === b.cwd && a.on === b.on && a.space === b.space;

export class Panel {
  constructor(cx) {
    this.focus = cx.focus_handle();
    this.message = "";
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => { this.message = this.input.value(); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    if (!checking()) cx.timer.every(1000, cx => {
      if (window()?.active !== false && Date.now() >= this.due) this.refresh(cx);
    });
  }

  close() { this.watch?.cancel(); this.input.release(); }

  /** Loads the current folder; `at` changes identity on every move, so late answers are dropped. */
  refresh(cx) {
    const now = location(), here = same(this.at, now) ? this.at : now;
    if (here !== this.at) {
      this.watch?.cancel(); this.watch = null;
      this.at = here; this.root = null; this.files = []; this.error = null; this.note = null; this.loading = false;
      // A message belongs to the repository it was written for.
      if (this.message) { this.message = ""; this.input.set_value(""); }
    }
    this.due = Date.now() + POLL;
    if (!here.cwd) return;
    if (this.loading) { this.again = true; return; }
    this.loading = true; this.again = false;
    cx.spawn(async cx => {
      try {
        const root = await topLevel(here.cwd, here.on);
        if (this.at !== here) return;
        this.root = root;
        if (!root) { this.files = []; this.error = null; return; }
        if (!here.on && !this.watch && !checking()) this.follow(here, root, cx);
        const files = await changes(root, here.on);
        if (this.at === here) { this.files = files; this.error = null; }
      } catch (e) {
        if (this.at === here) this.error = String(e?.message ?? e);
      } finally {
        if (this.at === here) {
          this.loading = false; this.loaded = true;
          this.due = this.again ? 0 : Date.now() + POLL;
        }
        cx.notify();
      }
    });
  }

  follow(here, root, cx) {
    this.watch = watchFolder(root);
    cx.spawn(async cx => {
      try {
        while (this.at === here) {
          const paths = await this.watch;
          if (this.at !== here) return;
          if (paths.length) this.refresh(cx);
          await cx.sleep(500);
          if (this.at === here) this.watch = watchFolder(root);
        }
      } catch { /* Too many folders to watch: the timer still refreshes. */ }
    });
  }

  show(path, cx) {
    const { root } = this, { on } = this.at;
    if (!root) return;
    const key = JSON.stringify([on, root]);
    // The diff tab scrolls to `path` whenever `n` moves on.
    setShared("code-changes.target", { key, path, n: (shared("code-changes.target")?.n ?? 0) + 1 });
    openTab("code-changes", key, "Diff", { view: "diff", root, on }, cx);
  }

  log(cx) {
    const { root } = this, { on } = this.at;
    try { openTab("git-log", JSON.stringify([on, root]), "Log", { root, on }, cx); }
    catch (e) { notify({ title: "Cannot open the git log", body: String(e?.message ?? e), level: "error" }); }
  }

  commit(cx) {
    const message = this.message.trim(), { root, at } = this;
    if (!message || !root || !this.files.length || this.busy) return;
    this.busy = true; this.note = null;
    cx.spawn(async cx => {
      try {
        await commitAll(root, at.on, message);
        if (this.at === at) { this.message = ""; this.input.set_value(""); }
      } catch (e) {
        if (this.at === at) this.note = `Commit failed: ${e?.message ?? e}`;
      } finally {
        this.busy = false;
        this.refresh(cx);
        cx.notify();
      }
    });
    cx.notify();
  }

  row(file, t) {
    const parts = file.path.split("/"), name = parts.pop();
    const small = (text, color) => div().flex_none().text_size(11).text_color(color).child(text);
    return h_flex().w_full().h(ROW).px(8).gap(8).items_center().rounded(6).cursor_pointer().hover(s => s.bg(t.hover))
      .child(div().w(12).flex_none().text_size(11).text_color(statusColor(t, file.status)).child(file.status))
      .child(div().flex_none().max_w(220).truncate().child(name))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(parts.join("/")))
      .when(file.add > 0, el => el.child(small(`+${file.add}`, t.ansi2)))
      .when(file.del > 0, el => el.child(small(`−${file.del}`, t.ansi1)));
  }

  link(id, label, t, action) {
    return div().id(id).px(7).h(22).flex_none().flex().items_center().rounded(6).cursor_pointer().text_size(12).text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => action(cx)).child(label);
  }

  render(cx) {
    if (!same(this.at, location())) this.refresh(cx);
    const t = theme(), bare = props()?.bare === true, { files, root } = this;
    const ready = Boolean(this.message.trim() && root && files.length && !this.busy);
    const note = this.error ?? (files.length ? null : !this.at.cwd ? "No folder" : this.loading && !root ? "Loading changes…" : root ? "No uncommitted changes" : "Not a git repository");
    return v_flex().id("code-changes").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.bg(t.background).border_1().border_color(t.border).rounded(10))
      .track_focus(this.focus)
      .on_key_down((e, cx) => { if (e.key === "escape" && this.typing) { this.focus.focus(); cx.stop_propagation(); } })
      .child(h_flex().h(32).flex_none().pl(14).pr(8).gap(6).items_center().text_size(12.5)
        .child(div().font_medium().child("Changes"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(root ? `${repoName(root)} · ${files.length}` : ""))
        .when(files.length > 0, el => el.child(this.link("diff", "Diff", t, cx => this.show(null, cx))))
        .when(Boolean(root), el => el.child(this.link("log", "Log", t, cx => this.log(cx)))))
      .when(Boolean(note), el => el.child(div().flex_none().px(14).py(8).text_size(12).text_color(this.error ? t.ansi1 : t.dim).child(note)))
      .child(div().flex_1().min_h(0).px(6).relative()
        .child(v_virtual_list("code-changes-list", files.length, ROW, i => files[i].path,
          range => files.slice(range.start, range.end).map(file => this.row(file, t)))
          .on_item_click((path, cx) => this.show(path, cx)).size_full())
        .child(Scrollbar.vertical("code-changes-list").absolute().inset_0()))
      .when(Boolean(this.note), el => el.child(div().flex_none().px(14).py(6).text_size(11.5).text_color(t.ansi1).child(this.note)))
      .when(Boolean(root), el => el.child(h_flex().flex_none().p(8).gap(8).border_t(1).border_color(t.border)
        .child(div().id("message").flex_1().min_w(0).h(30).px(10).flex().items_center().rounded(7).border_1().border_color(this.typing ? t.accent : t.border)
          .child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("commit").h(30).px(12).flex_none().flex().items_center().rounded(7).text_size(12).tooltip("Stage everything and commit")
          .bg(ready ? t.solid : t.raised).text_color(ready ? t.solid_foreground : t.dim).when(ready, el => el.cursor_pointer())
          .on_click((_e, cx) => this.commit(cx)).child(this.busy ? "Committing…" : "Commit all"))));
  }
}
