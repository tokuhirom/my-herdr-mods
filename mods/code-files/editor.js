import { div } from "gpui-kit";
import { Editor, EditorState, h_flex, v_flex } from "gpui-base";
import { checking, exec, home, notify, readTextFile, settings, theme, writeTextFile } from "herdr";
import { PaneFocus, paneShown } from "./context.js";
import { imageLink, isMarkdown, pasteCommand, pasteResult } from "./paste-image.js";
import { Preview } from "./preview.js";
import { indentOf, languageOf, toDisk, toEditor } from "./text.js";

const POLL = 2000, DRAFT_DELAY = 400;

/** Edits one file. `disk` is the file as last read or written: saving requires it to still be
 *  what is there, so an agent's edit is never overwritten without asking. */
export class EditorPane {
  constructor({ file, on }, cx) {
    this.file = file; this.on = on ?? null;
    this.paneFocus = new PaneFocus("code-files", JSON.stringify([this.on, file]));
    this.preview = isMarkdown(file) ? new Preview(file, this.on, cx) : null;
    this.previewing = Boolean(this.preview) && localStorage.getItem("preview") === "1";
    this.disk = null; this.dirty = false; this.conflict = false; this.saving = false; this.edits = 0;
    cx.spawn(async cx => { await this.load(); cx.notify(); });
    if (!checking()) cx.timer.every(POLL, cx => { if (paneShown("code-files")) this.poll(cx); });
  }

  get readonly() { return Boolean(this.on) || this.unsafe; }

  async load() {
    let text;
    try { text = await readTextFile(this.file, { on: this.on }); }
    catch { this.error = "Cannot open this file (binary, larger than 1 MiB, or unreadable)"; return; }
    const draft = this.on ? null : this.readDraft();
    if (text === null && !draft) { this.error = "This file does not exist"; return; }
    if (text?.includes("\0")) { this.error = "Binary file"; return; }
    // A draft keeps the version it was based on, so a newer file still shows as a conflict.
    this.disk = draft ? draft.base : text;
    const { shown, crlf, mixed } = toEditor(draft ? draft.text : text);
    this.crlf = draft ? draft.crlf : crlf;
    // Saving would rewrite every line ending, so leave these files alone.
    this.unsafe = mixed;
    const t = theme(), { tabSize, hardTabs } = indentOf(shown);
    this.state = EditorState.new({
      language: languageOf(this.file), value: shown, readonly: this.readonly, tab_size: tabSize, hard_tabs: hardTabs,
      font_family: settings().font_family,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6, boolean: t.ansi1 },
    });
    if (draft) {
      this.conflict = text !== draft.base && text !== draft.text;
      this.message = "Restored unsaved changes";
    }
    this.compare();
    this.state.on("change", (_e, cx) => this.changed(cx));
    this.state.on("paste_other", (_e, cx) => this.pasteImage(cx));
  }

  text() { return toDisk(this.state.value(), this.crlf); }
  compare() { this.dirty = !this.readonly && this.text() !== this.disk; }

  changed(cx) {
    const was = this.dirty, edit = ++this.edits;
    this.compare();
    if (was !== this.dirty || this.message) { this.message = null; cx.notify(); }
    cx.spawn(async cx => { await cx.sleep(DRAFT_DELAY); if (edit === this.edits) this.keepDraft(); });
  }

  /** Saves a pasted image beside a Markdown file and links to it, as VS Code does. */
  pasteImage(cx) {
    if (this.readonly || this.pasting || !isMarkdown(this.file)) return;
    this.pasting = true;
    cx.spawn(async cx => {
      try {
        const name = pasteResult(await exec(...pasteCommand(this.file.slice(0, this.file.lastIndexOf("/")) || "/")));
        if (!name || !this.state) return;
        const { text, start, end } = imageLink(name), at = this.state.selected_range(), from = Math.min(at.start, at.end);
        this.state.replace(text);
        this.state.set_selected_range({ start: from + start, end: from + end });
        // Whether or not the edit reported itself, "Unsaved" and the draft must follow it.
        this.changed(cx);
      } catch (e) {
        this.message = `Paste failed: ${e?.message ?? e}`;
      } finally {
        this.pasting = false;
        cx.notify();
      }
    });
  }

  togglePreview(cx) {
    if (!this.preview || !this.state) return;
    this.previewing = !this.previewing;
    if (this.previewing) {
      localStorage.setItem("preview", "1");
      // The images may have changed since the last time.
      this.preview.text = null;
    } else localStorage.removeItem("preview");
    cx.notify();
    // What takes the keyboard has to be on screen first.
    cx.spawn(async cx => { await cx.sleep(50); this.target()?.focus(); });
  }

  /** What the keyboard belongs to. */
  target() { return this.state && this.previewing ? this.preview.focus : this.state; }

  // Storage belongs to this mod with these props, that is to this file.
  readDraft() {
    try { return JSON.parse(localStorage.getItem("draft")); } catch { return null; }
  }
  keepDraft() {
    if (checking() || !this.state || this.readonly) return;
    if (!this.dirty) localStorage.removeItem("draft");
    else localStorage.setItem("draft", JSON.stringify({ text: this.text(), base: this.disk, crlf: this.crlf }));
  }

  async poll(cx) {
    if (!this.state || this.saving) return;
    const before = this.disk;
    let text;
    try { text = await readTextFile(this.file, { on: this.on }); } catch { return; }
    if (this.saving || !this.state || this.disk !== before) return;
    const conflict = text !== this.disk && text !== this.text();
    if (text === this.disk) {
      if (this.conflict) { this.conflict = false; cx.notify(); }
    } else if (!conflict) {
      this.disk = text; this.conflict = false; this.compare(); this.keepDraft(); cx.notify();
    } else if (!this.dirty && text !== null) {
      this.replace(text); cx.notify();
    } else if (!this.conflict) {
      this.conflict = true; cx.notify();
    }
  }

  replace(text) {
    const { shown, crlf, mixed } = toEditor(text), at = this.state.selected_range();
    this.disk = text; this.crlf = crlf; this.conflict = false; this.message = null;
    if (mixed) { this.state.release(); this.state = null; this.error = "This file now mixes line endings; open it again to view it"; return; }
    this.state.set_value(shown);
    this.state.set_selected_range({ start: Math.min(at.start, shown.length), end: Math.min(at.end, shown.length) });
    this.compare();
    this.keepDraft();
  }

  reload(cx) {
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(this.file);
        if (text === null) this.message = "This file was deleted. Overwrite creates it again.";
        else this.replace(text);
      } catch (e) { this.message = `Reload failed: ${e?.message ?? e}`; }
      cx.notify();
    });
  }

  save(cx, overwrite = false) {
    if (!this.state || this.readonly || this.saving || (!this.dirty && !overwrite)) return;
    this.saving = true; this.message = null;
    const text = this.text();
    cx.spawn(async cx => {
      try {
        const expected = overwrite ? await readTextFile(this.file) : this.disk;
        await writeTextFile(this.file, text, expected);
        this.disk = text; this.conflict = false;
        // Typing during the save leaves the editor dirty.
        this.compare(); this.keepDraft();
      } catch (e) {
        const now = await readTextFile(this.file).catch(() => this.disk);
        if (now !== this.disk) this.conflict = true;
        else this.message = `Save failed: ${e?.message ?? e}`;
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
    cx.notify();
  }

  close() {
    if (this.state && this.dirty) {
      this.keepDraft();
      notify({ title: "Unsaved changes kept", body: `Open ${this.file.split("/").pop()} again to continue`, level: "warning" });
    }
    this.state?.release();
    this.state = null;
  }

  button(id, label, t, action, primary = false) {
    return div().id(id).h(22).px(10).flex_none().flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover(s => s.opacity(0.85)).on_click((_e, cx) => action(cx)).child(label);
  }

  render(cx) {
    this.paneFocus.check(() => this.target(), cx);
    const previewing = this.previewing && this.state;
    if (previewing) this.preview.update(this.state.value(), cx);
    const t = theme(), font = settings(), base = home();
    const path = !this.on && this.file.startsWith(`${base}/`) ? `~${this.file.slice(base.length)}` : this.file;
    const state = this.saving ? "Saving…" : this.dirty ? "Unsaved" : this.on ? `Read-only · ${this.on}` : this.unsafe ? "Read-only · mixed line endings" : "";
    return v_flex().id("code-editor").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        const { control, platform, alt, shift } = e.modifiers;
        if (control === platform || alt) return;
        if (e.key === "s" && !shift) { cx.stop_propagation(); this.save(cx); }
        else if (e.key === "v" && shift && this.preview) { cx.stop_propagation(); this.togglePreview(cx); }
      })
      .child(h_flex().h(32).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border).text_size(12)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(path))
        .child(div().flex_none().text_color(this.dirty ? t.blocked : t.dim).child(state))
        .when(Boolean(this.preview && this.state), el => el.child(this.button("preview", previewing ? "Edit" : "Preview", t, cx => this.togglePreview(cx))))
        .when(this.dirty && !this.conflict, el => el.child(this.button("save", "Save", t, cx => this.save(cx), true))))
      .when(this.conflict, el => el.child(h_flex().flex_none().px(14).py(6).gap(10).items_center().bg(`${t.blocked}22`).text_size(12)
        .child(div().flex_1().min_w(0).child("This file changed on disk since you started editing."))
        .child(this.button("reload", "Reload from disk", t, cx => this.reload(cx)))
        .child(this.button("overwrite", "Overwrite", t, cx => this.save(cx, true)))))
      .when(Boolean(this.message), el => el.child(div().flex_none().px(14).py(6).text_size(12).text_color(t.blocked).child(this.message)))
      .child(previewing ? this.preview.render(font.font_size ?? 14) : this.state
        ? Editor.new(this.state).font_family(font.font_family ?? "JetBrains Mono").text_size(font.font_size ?? 14).flex_1().min_h(0)
        : div().p(14).text_color(t.dim).child(this.error ?? "Loading…"));
  }
}
