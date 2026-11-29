export const REPO_URL = "https://github.com/tigawanna/assets-toolbox";
export const RELEASES_URL = `${REPO_URL}/releases`;
export const ISSUES_URL = `${REPO_URL}/issues`;
export const NEW_ISSUE_URL = `${REPO_URL}/issues/new`;
export const PULLS_URL = `${REPO_URL}/pulls`;
export const NEW_PULL_URL = `${REPO_URL}/compare`;

/** Build a GitHub "new issue" URL with the form fields filled in. */
export function buildIssueUrl(input: { title: string; body: string; label?: string }): string {
  const params = new URLSearchParams({
    title: input.title.trim(),
    body: input.body.trim(),
  });
  if (input.label) params.set("labels", input.label);
  return `${NEW_ISSUE_URL}?${params.toString()}`;
}

interface RuntimeWindow extends Window {
  runtime?: { BrowserOpenURL?: (url: string) => void };
}

/** In the Wails webview, target=_blank is unreliable — ask the host to open it. */
export function openExternal(url: string): void {
  if (typeof window === "undefined") return;
  const runtime = (window as RuntimeWindow).runtime;
  if (typeof runtime?.BrowserOpenURL === "function") {
    runtime.BrowserOpenURL(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
