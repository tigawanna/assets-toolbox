/* Settings → Version: the version running, the newest release, and the five
   before this one. An earlier version downloads into the Downloads folder;
   installing it is up to the user, since a running app can't swap itself for
   an older build. */
import { useState } from "react";
import {
  downloadVersion,
  installUpdate,
  refreshVersions,
  revealDownload,
  useVersionInfo,
  type Release,
} from "./releases";
import "./releases.css";

export function VersionSettings() {
  const info = useVersionInfo();
  const [checking, setChecking] = useState(false);
  const update = info?.updateAvailable ? info.latest : undefined;
  const current = info?.devBuild
    ? `a development build (${info.current})`
    : `version ${info?.current ?? "…"}`;

  async function check() {
    setChecking(true);
    try {
      await refreshVersions();
    } catch {
      // The error is stored in info.error by Go and shown below.
    } finally {
      setChecking(false);
    }
  }

  return (
    <section className="settings-card" id="version">
      <div className="settings-card-head">
        <p className="settings-eyebrow">About</p>
        <h2>Version</h2>
        <p>You are running {current}.</p>
      </div>
      <div className="version-row">
        <small className="version-muted">
          {info?.checkedAt
            ? `Checked GitHub at ${new Date(info.checkedAt).toLocaleTimeString()}.`
            : "Not checked yet."}
          {info?.error ? ` Last check failed: ${info.error}` : ""}
        </small>
        <button
          type="button"
          className="version-button"
          disabled={checking}
          onClick={() => void check()}
        >
          {checking ? "Checking…" : "Check for updates"}
        </button>
      </div>
      {update ? (
        <div className="version-update-banner" data-test="version-update-banner">
          <span>Version {update.version} is available.</span>
          {info?.canSelfUpdate ? (
            <button type="button" className="version-button" onClick={() => void installUpdate()}>
              Update now
            </button>
          ) : (
            <DownloadButton release={update} />
          )}
        </div>
      ) : null}
      <div className="version-list-head">Earlier versions</div>
      {info && (info.previous ?? []).length === 0 ? (
        <small className="version-muted">No earlier releases to go back to.</small>
      ) : null}
      <ul className="version-list">
        {(info?.previous ?? []).map((release) => (
          <li key={release.version}>
            <span>
              <strong>{release.version}</strong>
              <small className="version-muted">
                {" "}
                {new Date(release.publishedAt).toLocaleDateString()}
              </small>
            </span>
            <DownloadButton release={release} />
          </li>
        ))}
      </ul>
      <small className="version-muted">
        Going back saves the older build in your Downloads folder. Quit this app before you run it;
        on Windows and macOS you may need to uninstall this version first. Your projects stay where
        they are, but an older version may not understand changes a newer one made.
      </small>
    </section>
  );
}

function DownloadButton({ release }: { release: Release }) {
  const [state, setState] = useState<{ busy: boolean; path?: string; error?: string }>({
    busy: false,
  });
  if (state.path) {
    const path = state.path;
    return (
      <button type="button" className="version-button" onClick={() => void revealDownload(path)}>
        Show in folder
      </button>
    );
  }
  return (
    <span className="version-download">
      {state.error ? <small className="version-error">{state.error}</small> : null}
      <button
        type="button"
        className="version-button"
        disabled={state.busy || !release.assetName}
        title={release.assetName ? undefined : "No build for this computer in that release"}
        onClick={() => {
          setState({ busy: true });
          downloadVersion(release.version)
            .then((path) => setState({ busy: false, path }))
            .catch((cause: unknown) => setState({ busy: false, error: String(cause) }));
        }}
      >
        {state.busy ? "Downloading…" : "Download"}
      </button>
    </span>
  );
}
