# Working on my-herdr-mods

Mods for the Herdr **desktop app** (`herdr-app`), written in JavaScript on gpui-kit. They are
not plugins for the `herdr` terminal program (`herdr-plugin.toml`), which is a separate system.

Write commit messages, pull requests, comments and documentation in English.

## References

The app writes its own documentation, matching the installed version, on every start:

- `~/.config/herdr-app/AGENTS.md`: how mods, layouts, keys and commands work. Read it first.
- `~/.config/herdr-app/herdr.d.ts`: the `herdr` module.
- `~/.config/herdr-app/mods/files/gpui-kit.d.ts`: elements and controls (`Editor`, virtual lists).
- `~/.config/herdr-app/mods/{files,changes}/main.js`: the shipped panels ours replace.

Do not edit shipped mods or layouts; the app restores them on start.

## Layout

- `mods/<name>/`: one folder per mod. `main.js` picks the view from `props()`: the side panel,
  or the tab it opens in the main area.
- `shared/`: code used by several mods. Herdr refuses imports from outside a mod's folder, so
  each mod carries copies. **Edit `shared/`, then run `npm run sync`.** Never edit the copies.
  `scripts/shared-files.mjs` lists which mod gets what; a test fails when they differ.
- `scripts/install.mjs`: links the mods and derives the `workbench` layout from `main`. The Changes
  block becomes a stack of Changes and Log that keeps the id `changes`, because Herdr's tab bar only
  has buttons for the ids `files` and `changes`. `shared/panel-tabs.js` switches between the two.
- `mods/code-files/icons/` and `icon-tables.js`: copied from catppuccin/vscode-icons (MIT) by
  `scripts/import-icons.mjs`. Do not edit them, and keep `icons/LICENSE` with them. `icons.js` is ours.
- `test/`: Node tests for the modules that import nothing from Herdr (`diff.js`, `status.js`,
  `log.js`, `text.js`, `icons.js`, `markdown.js`, `paste-image.js`). Keep parsing in such modules so it stays testable.
- `e2e/`: tests that drive the mods in a real Herdr app.

`gpui-kit.d.ts` and `jsconfig.json` appear in each mod folder when the app loads it. They are
the app's and are ignored by git.

## Checks

```sh
npm ci
npm run sync
npm run lint
npm test
for m in mods/*/; do herdr-app check "$m"; done
```

CI runs the lint ([Biome](https://biomejs.dev), rules only: it does not format) and the tests on every
pull request. It cannot run `herdr-app check`, so run that yourself.

`check` only renders the first state, so also run the e2e tests (about 35 seconds, Linux only):

```sh
npm run test:e2e
```

They start a separate Herdr app on a virtual display (`Xvfb`, `xdotool`, Mesa's lavapipe) and use real
clicks and keys. `e2e/app.mjs` gives it its own `HOME`, runtime folder and herdr-core. Keep it that
way, and never test in the person's app: it may be holding their running terminals. To try something
by hand, write a script that uses `App` and takes screenshots with `herdr-app shot`.

- Check results in files, git, `herdr-app ls` and the mods' stored state, not in pixels. A failed test
  leaves a screenshot in `e2e/failures/`.
- Clicks use the positions in `at`, for the default window size. Update them when a panel's layout changes.
- After fixing a bug, put it back for a moment to see that its test fails.

## Things that are easy to get wrong

- **Never lose an edit.** Save with the content the editor last saw as `writeTextFile`'s
  `expected`. A restored draft keeps the version it was *based on*, not what is on disk now;
  otherwise the conflict warning disappears and saving overwrites someone else's change.
- `location()` returns a new object each time. Compare it by value, and use the stored `this.at`
  as the token that tells a late answer from a current one.
- A mod pane has no folder. `location()` remembers the last terminal's, so the panels stay on the
  project while one of our tabs is focused.
- `panes()` does not say what a mod pane shows, so `openTab` records pane → key in shared state to
  find an open tab again, also after a restart.
- Focus asked for in `init` is lost when the pane itself takes focus. Use `PaneFocus`, which
  also checks that the pane is this copy's: hidden copies render too, and must not take the keyboard.
- `scroll_to_item` moves only as far as needed, whatever its strategy says. See `DiffView.reveal`.
- Mods cannot read images from the clipboard or write binary files; `paste-image.js` does both in `sh`.
- `TextView.markdown` draws no images, and `image()` reads only from inside `appHome()`. The preview cuts
  the text at its images and shows them through links in `data/code-files-preview`. See `markdown.js`.
- Rows of a virtual list cannot have handlers. Use `on_item_click` on the list.
- Git reads must not write under `.git`, or the folder watch triggers itself. Use `git()` from
  `shared/git.js`.
- Run programs with `exec(..., { on })` so spaces on other machines work.
- Guard timers, watches and writes in `init` with `checking()`: `herdr-app check` runs it for real.
- Hidden tabs stay alive. Poll only when `paneShown()` says the tab is on screen.
