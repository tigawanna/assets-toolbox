import { Bot, Check } from "lucide-react";

import { useAgentActivity } from "../../lib/agent-activity";

function editCount(edits: number): string {
  if (edits === 0) return "";
  return ` · ${edits} ${edits === 1 ? "edit" : "edits"}`;
}

/** What a connected agent is doing, and when it says it is done. */
export function AgentStatusItem() {
  const { phase, detail, edits } = useAgentActivity();
  if (phase === "none") return null;
  let label = `Agent: ${detail}`;
  if (phase === "paused") label = "Agent paused";
  if (phase === "done") label = "Agent finished";
  return (
    <span
      className={`statusbar-item agent-status ${phase}`}
      role="status"
      title={
        phase === "paused" ? "Nothing from the agent for a while. Its edits are saved." : detail
      }
    >
      {phase === "done" ? (
        <Check size={12} aria-hidden="true" />
      ) : (
        <Bot size={12} aria-hidden="true" />
      )}
      <span>
        {label}
        {editCount(edits)}
      </span>
    </span>
  );
}
