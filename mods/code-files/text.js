// Text rules for the editor. No Herdr imports: test/ runs it under Node.

const LANGUAGES = {
  ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js",
  toml: "yaml", yml: "yaml", jsonc: "json", svelte: "html", vue: "html", markdown: "md",
};

export function languageOf(path) {
  const name = path.split("/").pop(), dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "txt";
  return LANGUAGES[ext] ?? ext;
}

/** The editor works with "\n"; `crlf` files get their endings back in `toDisk`. */
export function toEditor(text) {
  const crlf = text.split("\r\n").length - 1, cr = text.split("\r").length - 1, lf = text.split("\n").length - 1;
  const mixed = cr > 0 && !(cr === crlf && lf === crlf);
  return { shown: mixed ? text : text.replaceAll("\r\n", "\n"), crlf: crlf > 0 && !mixed, mixed };
}

export const toDisk = (text, crlf) => crlf ? text.replaceAll("\n", "\r\n") : text;

/** The indent a file already uses: tabs, or its smallest indent of 2 to 8 spaces. */
export function indentOf(text) {
  let tabs = 0, spaces = 0, size = 9;
  for (const line of text.split("\n", 500)) {
    if (line[0] === "\t") tabs++;
    else {
      const width = /^ */.exec(line)[0].length;
      // One space is a comment's continuation (" * …"), not an indent.
      if (width < 2 || line[width] === "*") continue;
      spaces++;
      size = Math.min(size, width);
    }
  }
  if (tabs > spaces) return { tabSize: 4, hardTabs: true };
  return { tabSize: size > 8 ? 2 : size, hardTabs: false };
}
