// Which shared modules each mod carries a copy of.
export const USES = {
  "code-files": ["context.js", "git.js", "status.js"],
  "code-changes": ["context.js", "git.js", "status.js", "diff.js", "diff-view.js", "panel-tabs.js"],
  "git-log": ["context.js", "git.js", "diff.js", "diff-view.js", "panel-tabs.js"],
};
