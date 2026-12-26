// One mod, two views: the list of commits for the side panel, and with
// `view: "commit"` the selected commit's message and diff, in the main area.
import { View } from "gpui-kit";
import { props } from "herdr";
import { CommitPane } from "./commit.js";
import { Panel } from "./panel.js";

export default class GitLog extends View {
  init(_props, cx) {
    this.view = props()?.view === "commit" ? new CommitPane(props(), cx) : new Panel(cx);
  }
  render(cx) { return this.view.render(cx); }
  async close(cx) { this.view.close(cx); }
}
