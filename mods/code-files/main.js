// One mod, two views: the file tree for the side panel, and with a `file` prop
// the editor it opens in the main area.
import { View } from "gpui-kit";
import { props } from "herdr";
import { EditorPane } from "./editor.js";
import { Tree } from "./tree.js";

export default class CodeFiles extends View {
  init(_props, cx) {
    this.view = props()?.file ? new EditorPane(props(), cx) : new Tree(cx);
  }
  render(cx) { return this.view.render(cx); }
  async close(cx) { this.view.close(cx); }
}
