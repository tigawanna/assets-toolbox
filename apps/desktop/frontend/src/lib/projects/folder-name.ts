/**
 * The folder's own name from a full path ("/home/me/work/acme-app" → "acme-app"),
 * used to prefill a new project's name. Handles POSIX and Windows separators and
 * trailing slashes; a bare root ("/" or "C:\") has no name and yields "".
 */
export function projectNameFromFolder(path: string): string {
  const segments = path
    .trim()
    .split(/[\\/]+/)
    .filter(Boolean);
  const last = segments.at(-1) ?? "";
  return /^[A-Za-z]:$/.test(last) ? "" : last;
}
