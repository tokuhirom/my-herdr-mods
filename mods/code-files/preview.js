import { div, image } from "gpui-kit";
import { TextView, v_flex } from "gpui-base";
import { appHome, exec, theme } from "herdr";
import { openTab } from "./context.js";
import { imageCommand, previewParts, resolveTarget } from "./markdown.js";

const IMAGES = "data/code-files-preview";

/** The rendered form of a Markdown file. It shows what the editor holds, saved or not. */
export class Preview {
  constructor(file, on, cx) {
    this.on = on; this.dir = file.slice(0, file.lastIndexOf("/")) || "/";
    this.focus = cx.focus_handle();
    this.text = null; this.parts = []; this.images = new Map();
  }

  update(text, cx) {
    if (text === this.text) return;
    this.text = text;
    this.parts = previewParts(text);
    this.load(cx);
  }

  /** Images on another machine are not here to show. */
  load(cx) {
    const targets = [...new Set(this.parts.filter(p => p.image).map(p => p.image))]
      .map(target => ({ target, path: resolveTarget(target, this.dir)?.path })).filter(t => t.path);
    if (this.on || !targets.length) return;
    const { text } = this;
    cx.spawn(async cx => {
      const r = await exec(...imageCommand(`${appHome()}/${IMAGES}`, targets.map(t => t.path))).catch(() => null);
      if (this.text !== text || r?.code !== 0) return;
      const names = r.stdout.split("\n");
      this.images = new Map(targets.map(({ target }, i) => [target, names[i] && `${IMAGES}/${names[i]}`]));
      cx.notify();
    });
  }

  follow(target, cx) {
    const to = resolveTarget(target, this.dir);
    if (to?.url) cx.open_url(to.url);
    else if (to) openTab("code-files", JSON.stringify([this.on, to.path]), to.path.split("/").pop(), { file: to.path, on: this.on }, cx);
  }

  part(part, i, t) {
    if (part.text !== undefined) {
      return TextView.markdown(`preview-${i}`, part.text).selectable(true).on_link_click((url, cx) => this.follow(url, cx));
    }
    const path = this.images.get(part.image);
    if (path) return div().py(6).child(image(path).max_w_full());
    const label = `${part.alt || "image"} (${part.image})`;
    return div().id(`preview-${i}`).py(6).text_color(t.dim).cursor_pointer().on_click((_e, cx) => this.follow(part.image, cx)).child(label);
  }

  render(font_size) {
    const t = theme();
    return div().id("preview").track_focus(this.focus).flex_1().min_h(0).overflow_y_scrollbar()
      .child(v_flex().w_full().max_w(860).px(24).py(16).gap(4).text_size(font_size)
        .children(this.parts.map((part, i) => this.part(part, i, t))));
  }
}
