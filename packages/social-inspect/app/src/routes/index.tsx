import { InspectorPage } from "@tigawanna/social-inspect/ui";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import { standaloneInspectorCapabilities } from "../host/node-capabilities";
import { validateInspectorSearch } from "../inspector-utils";

export const Route = createFileRoute("/")({
  validateSearch: validateInspectorSearch,
  component: StandaloneInspectorPage,
});

function StandaloneInspectorPage() {
  const { url } = Route.useSearch();
  const navigate = useNavigate();

  const handleUrlChange = useCallback(
    (nextUrl: string) => {
      void navigate({ to: "/", search: { url: nextUrl }, replace: true });
    },
    [navigate],
  );

  return (
    <InspectorPage
      capabilities={standaloneInspectorCapabilities}
      initialUrl={url}
      onUrlChange={handleUrlChange}
    />
  );
}
