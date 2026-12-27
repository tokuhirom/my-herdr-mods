// Prepares Markdown for the preview. No Herdr imports: test/ runs it under Node.
// Herdr's Markdown view draws no images, so an image on a line of its own becomes a separate
// part, and any other image becomes a link.

const TITLE = String.raw`(?:\s+(?:"[^"]*"|'[^']*'))?`;
const IMAGE = String.raw`!\[([^\]]*)\]\(\s*(<[^>]+>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)${TITLE}\s*\)`;
const ALONE = new RegExp(String.raw`^ {0,3}${IMAGE}\s*$`);
const DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

const unwrap = target => target.startsWith("<") ? target.slice(1, -1) : target;

/** Turns images into links, except in `code`. A badge, an image within a link, keeps its alt text. */
function linkImages(line) {
  return line.split(/(`+[^`]*`+)/).map((part, i) => i % 2 ? part : part
    .replace(new RegExp(String.raw`\[${IMAGE}\]`, "g"), (_, alt) => `[${alt || "image"}]`)
    .replace(new RegExp(IMAGE, "g"), (_, alt, target) => `[${alt || "image"}](${target})`)).join("");
}

/** `[{ text } | { image, alt }]`, in order. */
export function previewParts(markdown) {
  const parts = [], definitions = [];
  let lines = markdown.replaceAll("\r\n", "\n").split("\n"), text = [], fence = null;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    // Front matter would otherwise show as a rule and a heading.
    if (end > 0) lines = ["```yaml", ...lines.slice(1, end), "```", ...lines.slice(end + 1)];
  }
  const flush = () => { if (text.some(line => line.trim())) parts.push({ text: text.join("\n") }); text = []; };
  for (const line of lines) {
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
      text.push(line);
      continue;
    }
    if (mark) { fence = mark; text.push(line); continue; }
    if (DEFINITION.test(line)) definitions.push(line);
    const image = ALONE.exec(line);
    if (image) { flush(); parts.push({ image: unwrap(image[2]), alt: image[1] }); }
    else text.push(/^( {4}|\t)/.test(line) ? line : linkImages(line));
  }
  flush();
  // Each part is rendered by itself, so all of them need the link definitions.
  if (parts.length > 1 && definitions.length) for (const part of parts) if (part.text) part.text += `\n\n${definitions.join("\n")}`;
  return parts;
}

/** What a link or image target means from a file in `dir`: `{ url }`, `{ path }`, or null for neither. */
export function resolveTarget(target, dir) {
  if (/^https?:\/\//i.test(target)) return { url: target };
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) return null;
  let path = target.replace(/[?#].*$/, "");
  if (!path) return null;
  try { path = decodeURIComponent(path); } catch { /* A stray "%": use it as written. */ }
  const out = [];
  for (const name of (path.startsWith("/") ? path : `${dir}/${path}`).split("/")) {
    if (name === "..") out.pop();
    else if (name && name !== ".") out.push(name);
  }
  return { path: `/${out.join("/")}` };
}

// Herdr reads images only from its own folder, so the preview shows them through links there.
// A link is named after the image's content: a changed image gets a new name, and is not taken
// from the app's image cache.
const SCRIPT = `
dir=$1; shift
mkdir -p "$dir" || exit 1
find "$dir" -type l -mtime +1 -exec rm -f {} +
for file do
  name=
  case $file in
    *.[pP][nN][gG]|*.[jJ][pP][gG]|*.[jJ][pP][eE][gG]|*.[gG][iI][fF]|*.[wW][eE][bB][pP]|*.[sS][vV][gG]|*.[bB][mM][pP])
      if [ -f "$file" ] && [ -r "$file" ]; then
        name=$(cksum < "$file" | tr ' ' -).\${file##*.}
        rm -f "$dir/$name"
        ln -s "$file" "$dir/$name" || name=
      fi ;;
  esac
  printf '%s\\n' "$name"
done
`;

/** Links `paths` into `dir`, printing a name for each, empty when it is not a readable image. */
export const imageCommand = (dir, paths) => ["sh", ["-c", SCRIPT, "preview-images", dir, ...paths]];
