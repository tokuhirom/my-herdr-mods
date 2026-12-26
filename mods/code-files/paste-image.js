// Saves the clipboard's image as a file. No Herdr imports: test/ runs the script under Node.
// Mods can neither read an image from the clipboard nor write binary files, so a shell does both.

const SCRIPT = `
dir=$1
tmp=$(mktemp "\${TMPDIR:-/tmp}/code-files.XXXXXX") || exit 1
trap 'rm -f "$tmp"' EXIT
ext=png
pick() {
  for type in image/png image/jpeg image/gif image/webp; do
    if printf '%s\\n' "$1" | grep -qx "$type"; then ext=\${type#image/}; [ "$ext" = jpeg ] && ext=jpg; return 0; fi
  done
  return 1
}
if [ "$(uname)" = Darwin ]; then
  osascript -e 'on run argv' -e 'set img to the clipboard as «class PNGf»' \\
    -e 'set f to open for access POSIX file (item 1 of argv) with write permission' \\
    -e 'write img to f' -e 'close access f' -e 'end run' "$tmp" >/dev/null 2>&1 || exit 3
elif [ -n "$WAYLAND_DISPLAY" ]; then
  command -v wl-paste >/dev/null || { echo "Install wl-clipboard to paste images" >&2; exit 1; }
  pick "$(wl-paste --list-types 2>/dev/null)" || exit 3
  wl-paste --no-newline --type "$type" > "$tmp" || exit 1
else
  command -v xclip >/dev/null || { echo "Install xclip to paste images" >&2; exit 1; }
  pick "$(xclip -selection clipboard -t TARGETS -o 2>/dev/null)" || exit 3
  xclip -selection clipboard -t "$type" -o > "$tmp" || exit 1
fi
[ -s "$tmp" ] || exit 3
n=0
while [ "$n" -lt 1000 ]; do
  if [ "$n" -eq 0 ]; then name=image.$ext; else name=image-$n.$ext; fi
  # noclobber creates the file or fails: an existing image is never overwritten.
  if [ ! -e "$dir/$name" ] && [ ! -L "$dir/$name" ] && (set -C; : > "$dir/$name") 2>/dev/null; then
    cat "$tmp" > "$dir/$name" || { rm -f "$dir/$name"; echo "Cannot write $name" >&2; exit 1; }
    printf '%s' "$name"
    exit 0
  fi
  [ -w "$dir" ] || { echo "Cannot write to $dir" >&2; exit 1; }
  n=$((n + 1))
done
echo "Too many images in $dir" >&2
exit 1
`;

export const pasteCommand = dir => ["sh", ["-c", SCRIPT, "paste-image", dir]];

/** The new file's name, or null when the clipboard holds no image. Throws when saving fails. */
export function pasteResult({ code, stdout, stderr }) {
  if (code === 3) return null;
  if (code !== 0) throw new Error(stderr.trim() || "Cannot save the image");
  return stdout;
}

export const isMarkdown = path => /\.(md|markdown|mdx)$/i.test(path);

const ALT = "alt text";
/** The Markdown to insert, and where its alt text is, to leave it selected for typing over. */
export const imageLink = name => ({ text: `![${ALT}](${name})`, start: 2, end: 2 + ALT.length });
