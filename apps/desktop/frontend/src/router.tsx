import { lazy } from "react";
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { AppShell } from "./components/AppShell";
import { findPackage } from "./lib/catalog";
import { reportFrontendError } from "./lib/error-logging";
import { legacyBoardPath } from "./lib/legacy-route";
import { getActiveProjectId } from "./lib/projects/client";
import { ChangelogPage } from "./pages/ChangelogPage";
import { ErrorPage } from "./pages/ErrorPage";
import { FeedbackPage } from "./pages/FeedbackPage";
import { HelpPage } from "./pages/HelpPage";
import { HelpToolPage } from "./pages/HelpToolPage";
import { LogsPage, ProjectLogsPage } from "./pages/LogsPage";
import { McpPage } from "./pages/McpPage";
import { PackagePlaceholderPage } from "./pages/PackagePlaceholderPage";
import { ProjectDashboard } from "./pages/ProjectDashboard";
import { ProjectSettingsPage, SettingsPage } from "./pages/SettingsPage";
import { ProjectHome, projectToolSlug } from "./pages/ProjectHome";
import { StoragePage, ProjectStoragePage } from "./pages/StoragePage";
import { ProjectToolRoutePage } from "./routes/ProjectToolRoute";

function RootError({ error, info }: ErrorComponentProps) {
  reportFrontendError({
    kind: "boundary",
    message: error instanceof Error ? error.message : "This page could not be opened.",
    stack: error instanceof Error ? error.stack : undefined,
    source: info?.componentStack,
  });
  const message = error instanceof Error ? error.message : "This page could not be opened.";
  return <ErrorPage message={message} error={error} componentStack={info?.componentStack} />;
}

function NotFoundPage() {
  return <ErrorPage status={404} message="This page could not be found." />;
}

/**
 * Shared UI packages are rebuilt by watchers during `wails dev`. A route opened
 * mid-rebuild can import a module that is briefly missing; Vite answers that
 * request with index.html, producing "text/html is not a valid JavaScript MIME
 * type". A full rebuild can outlast a single retry, so back off a few times.
 */
function isTransientModuleError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /JavaScript MIME type|Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .* failed/i.test(
    error.message,
  );
}

const TRANSIENT_IMPORT_RETRY_DELAYS = [400, 1200, 2400];

function lazyRoute(load: Parameters<typeof lazy>[0]) {
  return lazy(async () => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await load();
      } catch (error) {
        const delay = TRANSIENT_IMPORT_RETRY_DELAYS[attempt];
        if (delay === undefined || !isTransientModuleError(error)) throw error;
        await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
      }
    }
  });
}

const rootRoute = createRootRoute({
  shellComponent: AppShell,
  errorComponent: RootError,
  notFoundComponent: NotFoundPage,
});

function redirectToProjectTool(tool: string) {
  return () => {
    const projectId = getActiveProjectId();
    if (!projectId) throw redirect({ to: "/" });
    throw redirect({
      to: "/projects/$projectId/$tool",
      params: { projectId, tool },
    });
  };
}

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: ProjectHome,
});

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "projects/$projectId",
  component: ProjectDashboard,
});

const projectLogsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "projects/$projectId/logs",
  component: ProjectLogsPage,
});

const projectStorageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "projects/$projectId/storage",
  component: ProjectStoragePage,
});

const projectSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "projects/$projectId/settings",
  component: ProjectSettingsPage,
});

const projectToolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "projects/$projectId/$tool",
  validateSearch: (search: Record<string, unknown>) => ({
    replayTour: typeof search.replayTour === "string" ? search.replayTour : undefined,
    // AI Generate: where to send the result ("compose" opens it in Icon Compose).
    returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
  }),
  component: ProjectToolRoutePage,
});

const mcpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "mcp",
  component: McpPage,
});

const helpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "help",
  component: HelpPage,
});

const helpToolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "help/$slug",
  component: HelpToolPage,
});

const changelogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "whats-new",
  component: ChangelogPage,
});

const feedbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "feedback",
  component: FeedbackPage,
});

const logsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "logs",
  component: LogsPage,
});

const storageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "storage",
  component: StoragePage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "settings",
  component: SettingsPage,
});

const packageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/$slug",
  beforeLoad: ({ params }) => redirectToProjectTool(projectToolSlug(params.slug)),
  loader: ({ params }) => ({ tool: findPackage(params.slug) }),
  component: PackageRoutePage,
});

function PackageRoutePage() {
  const { tool } = packageRoute.useLoaderData();
  return <PackagePlaceholderPage tool={tool} />;
}

const SvgComposeRoute = lazyRoute(() =>
  import("./routes/SvgComposeRoute").then((module) => ({ default: module.SvgComposeRoute })),
);
const ScreenshotStudioHomeRoute = lazyRoute(() =>
  import("./routes/ScreenshotStudioRoutes").then((module) => ({
    default: module.ScreenshotStudioHomeRoute,
  })),
);
const ScreenshotStudioBoardRoute = lazyRoute(() =>
  import("./routes/ScreenshotStudioRoutes").then((module) => ({
    default: module.ScreenshotStudioBoardRoutePage,
  })),
);
const CabraSoundRoute = lazyRoute(() =>
  import("./routes/CabraSoundRoute").then((module) => ({ default: module.CabraSoundRoute })),
);
const SocialInspectRoute = lazyRoute(() =>
  import("./routes/SocialInspectRoute").then((module) => ({ default: module.SocialInspectRoute })),
);
const ExpoAssetsRoute = lazyRoute(() =>
  import("./routes/ExpoAssetsRoute").then((module) => ({ default: module.ExpoAssetsRoute })),
);
const BrandAssetsRoute = lazyRoute(() =>
  import("./routes/BrandAssetsRoute").then((module) => ({ default: module.BrandAssetsRoute })),
);
const OgImagesRoute = lazyRoute(() =>
  import("./routes/OgImagesRoute").then((module) => ({ default: module.OgImagesRoute })),
);

const svgComposeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/svg-compose",
  beforeLoad: redirectToProjectTool("compose"),
  component: SvgComposeRoute,
});

const screenshotStudioRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/screenshot-studio",
  beforeLoad: redirectToProjectTool("studio"),
  component: ScreenshotStudioHomeRoute,
});

const screenshotBoardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/screenshot-studio/board/$projectId",
  beforeLoad: redirectToProjectTool("studio"),
  component: ScreenshotStudioBoardRoute,
});

const cabraSoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/cabra-sound",
  beforeLoad: redirectToProjectTool("sound"),
  component: CabraSoundRoute,
});

const expoAssetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/expo-assets",
  beforeLoad: redirectToProjectTool("expo"),
  component: ExpoAssetsRoute,
});

const brandAssetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/brand-assets",
  beforeLoad: redirectToProjectTool("brand"),
  component: BrandAssetsRoute,
});

const ogImagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/og-images",
  beforeLoad: redirectToProjectTool("og"),
  component: OgImagesRoute,
});

const socialInspectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "packages/social-inspect",
  beforeLoad: redirectToProjectTool("inspect"),
  validateSearch: (search: Record<string, unknown>) => ({
    url: typeof search.url === "string" ? search.url : "",
  }),
  component: SocialInspectRoute,
});

export const routeTree = rootRoute.addChildren([
  libraryRoute,
  helpRoute,
  helpToolRoute,
  changelogRoute,
  feedbackRoute,
  logsRoute,
  storageRoute,
  settingsRoute,
  mcpRoute,
  projectRoute,
  projectLogsRoute,
  projectStorageRoute,
  projectSettingsRoute,
  projectToolRoute,
  svgComposeRoute,
  screenshotStudioRoute,
  screenshotBoardRoute,
  cabraSoundRoute,
  expoAssetsRoute,
  brandAssetsRoute,
  ogImagesRoute,
  socialInspectRoute,
  packageRoute,
]);

function createDesktopHistory() {
  const history = createBrowserHistory();
  const legacyPath = legacyBoardPath(window.location.hash);
  if (legacyPath) history.replace(legacyPath);
  return history;
}

export function createAppRouter() {
  return createRouter({
    routeTree,
    history: createDesktopHistory(),
    defaultPreload: "intent",
    scrollRestoration: true,
  });
}

export const router = createAppRouter();
