/* The version at the right end of the status bar, always shown. When a newer
   release is out it reads "v0.2.10 → v0.2.11" in the accent colour; a click
   opens Settings at the Version card. */
import { Link } from "@tanstack/react-router";
import { ArrowUpCircle } from "lucide-react";
import { useVersionInfo } from "./releases";
import "./releases.css";

export function VersionStatusItem({ fallback }: { fallback?: string }) {
  const info = useVersionInfo();
  const current = info?.current ?? fallback;
  if (!current) return null;
  const label = info?.devBuild ? `v${current} (dev)` : `v${current}`;
  const update = info?.updateAvailable ? info.latest : undefined;
  return (
    <Link
      to="/settings"
      hash="version"
      className={update ? "statusbar-item version-update" : "statusbar-item muted"}
      title={update ? `Version ${update.version} is available` : "Version and earlier releases"}
      data-test="status-version"
    >
      {update ? <ArrowUpCircle size={12} aria-hidden="true" /> : null}
      <span>{update ? `${label} → v${update.version}` : label}</span>
    </Link>
  );
}
