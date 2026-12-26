// Commits on the left, the selected one's message and diff on the right.
import { View, div } from "gpui-kit";
import { h_flex, Scrollbar, v_flex, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { checking, props, theme } from "herdr";
import { location, PaneFocus, paneShown } from "./context.js";
import { DIFF_ARGS, parseDiff } from "./diff.js";
import { DiffView } from "./diff-view.js";
import { git, repoName, topLevel } from "./git.js";
import { ago, logArgs, parseLog } from "./log.js";

const PAGE = 200, POLL = 10000, ROW = 44, MORE = "more";

export default class GitLog extends View {
  init(_props, cx) {
    this.focus = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
    this.diff = new DiffView("git-log-diff");
    this.root = props()?.root ?? null; this.on = props()?.on ?? null;
    this.paneFocus = new PaneFocus("git-log", this.root && JSON.stringify([this.on, this.root]));
    this.commits = []; this.count = PAGE; this.all = false; this.selected = null; this.detail = null;
    this.refresh(cx);
    if (checking()) return;
    cx.timer.every(POLL, cx => { if (paneShown("git-log")) this.refresh(cx); });
  }

  async close() { this.closed = true; this.scroll.release(); this.diff.release(); }

  refresh(cx) {
    if (this.loading) { this.again = true; return; }
    this.loading = true; this.again = false;
    cx.spawn(async cx => {
      try {
        if (!this.root) {
          const { cwd, on } = location();
          this.root = cwd ? await topLevel(cwd, on) : null; this.on = on;
          if (!this.root) throw new Error("Not a git repository");
        }
        const { count, all } = this, text = await git(this.root, this.on, logArgs(count, all));
        if (this.closed) return;
        this.error = null; this.loaded = true;
        if (text !== this.text) {
          this.text = text; this.commits = parseLog(text);
          this.more = this.commits.length === count;
        }
        if (!this.commits.some(c => c.sha === this.selected) && this.commits.length) this.select(this.commits[0].sha, cx);
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        if (!this.closed) {
          if (this.again) this.refresh(cx);
          cx.notify();
        }
      }
    });
  }

  select(sha, cx) {
    if (sha === MORE) { this.count += PAGE; this.refresh(cx); return; }
    if (sha === this.selected) return;
    this.selected = sha; this.detail = null; this.detailError = null; this.diff.set([]);
    cx.notify();
    cx.spawn(async cx => {
      // Holding an arrow key passes over commits: only load the one it stops at.
      await cx.sleep(60);
      if (this.selected !== sha || this.closed) return;
      try {
        const head = await git(this.root, this.on, ["show", "-s", "--format=%an <%ae>%x1f%ad%x1f%B", "--date=iso", sha]);
        // A merge is shown as what it brought into its first parent.
        const patch = await git(this.root, this.on, ["show", "--format=", "-m", "--first-parent", "-M", ...DIFF_ARGS, sha]);
        if (this.selected !== sha || this.closed) return;
        const [author, date, ...body] = head.split("\x1f"), files = parseDiff(patch);
        this.detail = { author, date, body: body.join("\x1f").trim(), files };
        this.diff.set(files); this.diff.top();
      } catch (e) {
        if (this.selected === sha) this.detailError = String(e?.message ?? e);
      }
      if (!this.closed) cx.notify();
    });
  }

  key(e, cx) {
    const { control, alt, platform } = e.modifiers;
    if (control || alt || platform || !this.commits.length) return;
    const now = this.commits.findIndex(c => c.sha === this.selected), last = this.commits.length - 1;
    const to = { j: now + 1, down: now + 1, k: now - 1, up: now - 1, pagedown: now + 10, pageup: now - 10, home: 0, end: last }[e.key];
    if (to === undefined) return;
    cx.stop_propagation();
    if (now === last && to > last && this.more) { this.select(MORE, cx); return; }
    const index = Math.max(0, Math.min(last, to));
    this.scroll.scroll_to_item(index, "center");
    this.select(this.commits[index].sha, cx);
  }

  row(commit, t, now) {
    if (!commit) return h_flex().w_full().h(ROW).items_center().justify_center().cursor_pointer().text_color(t.muted).hover(s => s.bg(t.hover)).child(this.loading ? "Loading…" : "Load more");
    return v_flex().w_full().h(ROW).px(10).justify_center().gap(2).rounded(6).cursor_pointer()
      .bg(commit.sha === this.selected ? t.selected : t.background).hover(s => s.bg(t.hover))
      .child(h_flex().w_full().gap(6).items_center()
        .children(commit.refs.slice(0, 3).map(ref => div().flex_none().max_w(130).truncate().px(5).rounded(4).text_size(10.5)
          .bg(t.accent + "24").text_color(t.accent).child(ref.replace("HEAD -> ", ""))))
        .child(div().flex_1().min_w(0).truncate().child(commit.subject)))
      .child(h_flex().w_full().gap(8).text_size(11).text_color(t.dim)
        .child(div().flex_none().child(commit.short))
        .child(div().flex_1().min_w(0).truncate().child(commit.author))
        .child(div().flex_none().child(ago(commit.at, now))));
  }

  renderDetail(t) {
    const d = this.detail;
    if (!d) return div().flex_1().p(14).text_color(this.detailError ? t.ansi1 : t.dim).child(this.detailError ?? (this.selected ? "Loading commit…" : ""));
    const [subject, ...rest] = d.body.split("\n"), body = rest.join("\n").trim();
    return v_flex().flex_1().min_w(0).h_full()
      .child(v_flex().id("commit-message").flex_none().max_h(220).overflow_y_scroll().px(14).py(10).gap(4).border_b(1).border_color(t.border)
        .child(div().text_size(14).font_semibold().child(subject || "(no message)"))
        .child(div().text_size(11.5).text_color(t.dim).child(`${this.selected.slice(0, 12)} · ${d.author} · ${d.date}`))
        .when(Boolean(body), el => el.child(v_flex().pt(4).text_size(12.5).text_color(t.muted).children(body.split("\n").map(line => div().min_h(16).child(line))))))
      .child(this.diff.render("No file changes"));
  }

  render(cx) {
    this.paneFocus.check(() => this.closed ? null : this.focus, cx);
    const t = theme(), now = Date.now(), { commits } = this, total = commits.length + (this.more ? 1 : 0);
    return v_flex().id("git-log").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.focus).on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_down("left", () => this.focus.focus())
      .child(h_flex().h(32).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border).text_size(12)
        .child(div().font_medium().child(repoName(this.root) || "Git log"))
        .child(div().flex_1().text_color(t.dim).child(this.loaded ? `${commits.length}${this.more ? "+" : ""} commits` : ""))
        .child(div().id("all").px(8).h(22).flex().items_center().rounded(6).cursor_pointer().hover(s => s.bg(t.hover))
          .when(this.all, el => el.bg(t.selected)).text_color(this.all ? t.foreground : t.muted)
          .on_click((_e, cx) => { this.all = !this.all; this.refresh(cx); cx.notify(); }).child("All branches")))
      .when(Boolean(this.error), el => el.child(div().flex_none().px(14).py(8).text_color(t.ansi1).child(this.error)))
      .child(h_flex().flex_1().min_h(0).w_full().items_start()
        .child(div().w("36%").max_w(460).flex_none().h_full().px(4).relative().border_r(1).border_color(t.border)
          .child(v_virtual_list("git-log-list", total, ROW, i => commits[i]?.sha ?? MORE,
            range => Array.from({ length: range.end - range.start }, (_, i) => this.row(commits[range.start + i], t, now)))
            .track_scroll(this.scroll).on_item_click((sha, cx) => this.select(sha, cx)).size_full())
          .child(Scrollbar.vertical("git-log-list").absolute().inset_0()))
        .child(this.renderDetail(t)));
  }
}
