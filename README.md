# my-herdr-mods

Mods for the [Herdr](https://herdr.dev) desktop app (`herdr-app`): edit files, review
uncommitted changes and browse the git log in the main area, next to your terminals.

These are mods for the desktop app, not plugins for the `herdr` terminal program.

![The Diff tab beside the Changes panel](docs/changes.png)

| Mod | Where it shows | What it does |
|---|---|---|
| `code-files` | Files panel, and a tab per file | File tree with git status. Click a file to edit it. |
| `code-changes` | Changes panel, and a **Diff** tab | List of uncommitted changes and a commit box. Click a file to see its diff in the main area. |
| `git-log` | **Log** tab | Commits on the left, the selected commit's message and diff on the right. |

## Install

You need the Herdr app (developed against 0.1.21), git and Node.js. Start the app once first.

```sh
git clone https://github.com/tokuhirom/my-herdr-mods.git
cd my-herdr-mods
node scripts/install.mjs
herdr-app do layout.switch --name workbench
```

The installer links the mods into `~/.config/herdr-app/mods/` (or `$HERDR_APP_HOME`) and
writes a `workbench` layout: Herdr's own `main` layout with its Files and Changes panels
replaced by these. Your other layouts are left alone; `ctrl-shift-l` switches between them.
Run the installer again after a Herdr update to pick up changes to the `main` layout. That
rewrites `workbench.json`, so clone the layout if you want to customize it.

To uninstall, switch to another layout, then delete the three links in `mods/` and
`layouts/workbench.json`.

## Use

### Files

![Editing a file in a tab, with the file tree beside it](docs/files.png)

The Files button in the tab bar shows the tree of the focused terminal's folder.
Clicking a file opens it in a tab, or goes back to its tab if it is already open.
Files and folders that git ignores are gray.

- `ctrl-s` (`cmd-s` on macOS) or the Save button saves.
- If the file changes on disk, the editor reloads it. If you also have unsaved edits, it
  asks whether to reload or overwrite, and never overwrites on its own.
- Pasting an image into a Markdown file saves it beside the file as `image.png` (`image-1.png`,
  … if taken) and inserts `![alt text](image.png)`. On Linux this needs `xclip` (X11) or
  `wl-clipboard` (Wayland).
- Closing a tab with unsaved edits keeps them as a draft, restored when you open the file again.

### Changes

Clicking a file opens the Diff tab and scrolls to that file. The diff compares the
working tree with `HEAD`, staged or not, and includes untracked files. "Commit all" stages
everything (`git add -A`) and commits it.

### Log

![Commits with the selected commit's diff](docs/log.png)

Open it with the Log button in the Changes panel, or "Git log" in the command palette
(`ctrl-shift-p`). `j`/`k` or the arrow keys move between commits, Page Up/Down by ten, Home/End to
the ends. "All branches" includes every branch, remote and tag. A merge shows what it brought
into its first parent.

To open the log with a key, add this to `~/.config/herdr-app/keys.json`:

```json
{ "global": { "ctrl-shift-g": { "command": "tab.new", "args": { "mod": "git-log", "name": "Log" } } } }
```

## Limits

- Files on another machine open read-only, because Herdr mods can only write local files.
- Files over 1 MiB, binary files and files that mix line endings cannot be edited.
- There is no way to create, rename or delete files yet.
- A file's diff stops at 3,000 lines, and the first 200 untracked files are shown.
- Only tried on Linux with X11. Wayland and macOS should work; Windows without WSL will not (the tree uses `ls`).

## Development

See [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE), except the file icons in `mods/code-files/icons/`, which come from
[Catppuccin Icons for VSCode](https://github.com/catppuccin/vscode-icons) under
[their own MIT license](mods/code-files/icons/LICENSE). Logos in them belong to their owners.
