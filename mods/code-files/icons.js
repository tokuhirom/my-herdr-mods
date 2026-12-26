// Which icon a name gets. No Herdr imports: test/ runs it under Node.
import { fileExtensions, fileNames, folderNames, languageIds } from "./icon-tables.js";

// VS Code knows these files by language rather than by extension.
const LANGUAGES = {
  bash: "shellscript", bat: "bat", c: "c", cc: "cpp", cjs: "javascript", clj: "clojure", cmd: "bat", cpp: "cpp", cs: "csharp",
  cts: "typescript", cxx: "cpp", ex: "elixir", exs: "elixir", erl: "erlang", fs: "fsharp", h: "c", hpp: "cpp", hs: "haskell",
  htm: "html", jl: "julia", js: "javascript", jsx: "javascriptreact", kt: "kotlin", kts: "kotlin", markdown: "markdown", md: "markdown",
  mjs: "javascript", ml: "ocaml", mts: "typescript", pl: "perl", pm: "perl", ps1: "powershell", py: "python", raku: "raku", rb: "ruby",
  rs: "rust", sh: "shellscript", tex: "latex", tf: "terraform", ts: "typescript", tsx: "typescriptreact", txt: "plaintext",
  yml: "yaml", zsh: "shellscript",
};
const get = (map, key) => Object.hasOwn(map, key) ? map[key] : undefined;

export function fileIcon(name) {
  const file = name.toLowerCase(), named = get(fileNames, file);
  if (named) return named;
  // The longest extension wins: "a.test.ts" before "a.ts".
  for (let i = file.indexOf("."); i >= 0; i = file.indexOf(".", i + 1)) {
    const ext = file.slice(i + 1);
    const icon = get(fileExtensions, ext) ?? get(languageIds, get(LANGUAGES, ext) ?? ext);
    if (icon) return icon;
  }
  return "_file";
}

export function folderIcon(name, open) {
  return (get(folderNames, name.toLowerCase()) ?? "_folder") + (open ? "_open" : "");
}
