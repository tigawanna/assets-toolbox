import { useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { CHANGELOG, latestReleaseVersion } from "../lib/changelog";
import { openExternal, RELEASES_URL } from "../lib/github";
import { getSystemInfo } from "../lib/native";
import "./changelog.css";

function formatDate(value: string): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function ChangelogPage() {
  const navigate = useNavigate();
  const [installedVersion, setInstalledVersion] = useState("");

  useEffect(() => {
    let active = true;
    void getSystemInfo()
      .then((info) => {
        if (active) setInstalledVersion(info.version);
      })
      .catch(() => {
        // The release list is still useful without the installed version.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="changelog-page">
      <ToolHeader
        icon={<Sparkles size={16} aria-hidden="true" />}
        title="What's new"
        description="release notes · updates · fixes"
        actions={
          <>
            <ToolHeaderButton onClick={() => void navigate({ to: "/help" })}>Help</ToolHeaderButton>
            <ToolHeaderButton onClick={() => openExternal(RELEASES_URL)}>
              All releases
              <ArrowUpRight size={13} aria-hidden="true" />
            </ToolHeaderButton>
          </>
        }
      />

      <header className="changelog-hero">
        <p className="changelog-eyebrow">Release notes</p>
        <h1>What&apos;s new.</h1>
        <p className="changelog-lead">
          Assets Toolbox checks GitHub on launch and every six hours. When an update lands, this
          page explains what changed — no browser tab required.
        </p>
        <div className="changelog-version-row">
          <span className="changelog-version">
            Installed <strong>{installedVersion || "…"}</strong>
          </span>
          <span className="changelog-version">
            Latest <strong>{latestReleaseVersion()}</strong>
          </span>
        </div>
      </header>

      <div className="changelog-releases">
        {CHANGELOG.map((release, index) => (
          <article className="changelog-release" key={release.version}>
            <div className="changelog-release-head">
              <div className="changelog-release-meta">
                <span className="changelog-version-tag">v{release.version}</span>
                <time dateTime={release.date}>{formatDate(release.date)}</time>
              </div>
              {index === 0 ? <span className="changelog-latest">Latest release</span> : null}
            </div>
            <h2>{release.headline}</h2>
            {release.groups.map((group) => (
              <div className="changelog-group" key={group.title}>
                <h3>{group.title}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </article>
        ))}
      </div>

      <aside className="changelog-note">
        <RefreshCw size={17} aria-hidden="true" />
        <div>
          <strong>How updates work</strong>
          <p>
            Releases are verified with SHA256SUMS, staged next to the running app, then applied
            after a restart. Development builds and headless MCP mode never check for updates.
          </p>
        </div>
        <button type="button" onClick={() => openExternal(RELEASES_URL)}>
          View all releases
          <ArrowUpRight size={13} aria-hidden="true" />
        </button>
      </aside>
    </section>
  );
}
