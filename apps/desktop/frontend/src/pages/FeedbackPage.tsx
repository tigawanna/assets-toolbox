import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Bug,
  Check,
  GitPullRequest,
  Lightbulb,
  MessageSquareText,
  Send,
  Sparkles,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { buildIssueUrl, ISSUES_URL, NEW_PULL_URL, openExternal, PULLS_URL } from "../lib/github";
import { recentLogs } from "../lib/logs";
import { formatPlatform, getSystemInfo } from "../lib/native";
import "./feedback.css";

type Kind = "bug" | "idea" | "docs";

const KINDS: Array<{
  id: Kind;
  label: string;
  hint: string;
  icon: typeof Bug;
}> = [
  { id: "bug", label: "Bug", hint: "Something broke", icon: Bug },
  { id: "idea", label: "Idea", hint: "Make it better", icon: Lightbulb },
  { id: "docs", label: "Docs", hint: "Guide was unclear", icon: Sparkles },
];

export function FeedbackPage() {
  const navigate = useNavigate();
  const [kind, setKind] = useState<Kind>("bug");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [includeInfo, setIncludeInfo] = useState(true);
  const [includeLogs, setIncludeLogs] = useState(true);
  const [opened, setOpened] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    let body = details.trim();
    if (includeInfo) {
      try {
        const info = await getSystemInfo();
        const parts = [`${info.appName} ${info.version}`, formatPlatform(info)];
        if (info.goVersion) parts.push(`Go ${info.goVersion}`);
        body = [body, `---\n${parts.join(" · ")}`].filter(Boolean).join("\n\n");
      } catch {
        // System details are a nice-to-have; never block the report.
      }
    }

    if (includeLogs) {
      try {
        const logs = await recentLogs();
        if (logs.trim()) {
          const block = [
            "---",
            "<details><summary>Logs from the last hour</summary>",
            "",
            "```text",
            logs.slice(-12000),
            "```",
            "",
            "</details>",
          ].join("\n");
          body = [body, block].filter(Boolean).join("\n\n");
        }
      } catch {
        // Logs are a nice-to-have; never block the report.
      }
    }

    openExternal(buildIssueUrl({ title: cleanTitle, body, label: kind }));
    setOpened(true);
  }

  return (
    <section className="feedback-page">
      <ToolHeader
        icon={<MessageSquareText size={16} aria-hidden="true" />}
        title="Feedback"
        description="report a bug · suggest an idea · send a PR"
        actions={
          <>
            <ToolHeaderButton onClick={() => void navigate({ to: "/help" })}>Help</ToolHeaderButton>
            <ToolHeaderButton onClick={() => openExternal(ISSUES_URL)}>
              Browse issues
            </ToolHeaderButton>
          </>
        }
      />

      <header className="feedback-hero">
        <p className="feedback-eyebrow">Feedback</p>
        <h1>Make it better.</h1>
        <p className="feedback-lead">
          This project is built in the open. Tell us what broke or what you wish it did, and we'll
          pick it up on GitHub. If you'd rather fix it yourself, pull requests are always welcome.
        </p>
      </header>

      <div className="feedback-grid">
        <form className="feedback-form" onSubmit={submit}>
          <div className="feedback-field">
            <span className="feedback-label">What is this?</span>
            <div className="feedback-kinds" role="group" aria-label="Feedback type">
              {KINDS.map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`feedback-kind${kind === entry.id ? " selected" : ""}`}
                    aria-pressed={kind === entry.id}
                    onClick={() => setKind(entry.id)}
                    title={entry.hint}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{entry.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="feedback-field" htmlFor="feedback-title">
            <span className="feedback-label">Title</span>
            <input
              id="feedback-title"
              type="text"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                setOpened(false);
              }}
              placeholder="Short summary of the bug or idea"
              maxLength={120}
              required
            />
          </label>

          <label className="feedback-field" htmlFor="feedback-details">
            <span className="feedback-label">Details</span>
            <textarea
              id="feedback-details"
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              placeholder="What happened? What did you expect? Steps to reproduce help a lot."
              rows={7}
            />
          </label>

          <label className="feedback-check">
            <input
              type="checkbox"
              checked={includeInfo}
              onChange={(event) => setIncludeInfo(event.target.checked)}
            />
            <span>Include app version and platform</span>
          </label>

          <label className="feedback-check">
            <input
              type="checkbox"
              checked={includeLogs}
              onChange={(event) => setIncludeLogs(event.target.checked)}
            />
            <span>Attach logs from the last hour</span>
          </label>
          {includeLogs ? (
            <p className="feedback-note">
              Local logs are added to the issue body — review or remove them before posting.
            </p>
          ) : null}

          <div className="feedback-submit-row">
            <button className="feedback-submit" disabled={!title.trim()} type="submit">
              <Send size={14} aria-hidden="true" />
              Open GitHub issue
            </button>
            <span className="feedback-note" aria-live="polite">
              {opened ? (
                <>
                  <Check size={13} aria-hidden="true" /> Opened in your browser — finish the issue
                  there.
                </>
              ) : (
                "Opens GitHub with everything filled in."
              )}
            </span>
          </div>
        </form>

        <aside className="feedback-pr-card">
          <span className="feedback-pr-icon">
            <GitPullRequest size={20} aria-hidden="true" />
          </span>
          <p className="feedback-eyebrow">Even better</p>
          <h2>Fix it yourself?</h2>
          <p>
            Every tool is MIT licensed in this repo. Fork it, make your change on a branch, and open
            a pull request — small fixes and good ideas are especially welcome.
          </p>
          <div className="feedback-pr-actions">
            <button type="button" onClick={() => openExternal(PULLS_URL)}>
              Browse pull requests <ArrowUpRight size={13} aria-hidden="true" />
            </button>
            <button
              className="feedback-pr-primary"
              type="button"
              onClick={() => openExternal(NEW_PULL_URL)}
            >
              Open a pull request <ArrowUpRight size={13} aria-hidden="true" />
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
