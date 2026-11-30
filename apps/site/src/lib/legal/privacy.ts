import type { LegalDocument } from "./types";

const issues = "https://github.com/tigawanna/assets-toolbox/issues";

export const privacyPolicy: LegalDocument = {
  title: "Privacy Policy",
  lastUpdated: "November 30, 2026",
  intro:
    "assets-toolbox runs on your machine. There are no accounts, no sign-in, and no servers collecting your data. This policy explains what stays local and the few cases where your device talks to the internet.",
  sections: [
    {
      heading: "Who we are",
      body: `assets-toolbox (“we”, “us”) is a set of open-source tools that generate brand, social-preview, Expo, store-listing screenshot, and sound assets. The website is a static landing page; the tools themselves run as CLI commands or inside the Wails desktop app on your computer. Questions about this policy: [GitHub issues](${issues}).`,
    },
    {
      heading: "What we do not collect",
      body: "There are no accounts, sign-in forms, dashboards, or payment flows. We do not ask for a name, email address, login information, or any other personal detail — not even a username. We have no user database, we do not receive the files you open, and nothing is sent to us when you load the site or run a tool.",
    },
    {
      heading: "What stays on your device",
      body: "Your SVGs, images, SQLite boards, projects, custom themes, and exported PNGs, icons, and WAV files stay in your own folders. The desktop app writes structured diagnostic logs to a dated file in your user config directory on Linux, macOS, or Windows; those logs never leave your machine. This website stores one preference in browser local storage — `assets-toolbox-theme` — so it can remember light or dark mode. There are no analytics scripts and no tracking cookies.",
    },
    {
      heading: "Downloads and update checks",
      body: "Installing a package or the desktop app fetches public artifacts from npm and GitHub Releases; the installers verify a published SHA256 checksum before installing. Production desktop builds silently check the same GitHub Releases feed on launch and every six hours to see whether a newer version exists. Development builds skip that check. These requests carry only what GitHub needs to answer them, such as platform and architecture. They contain no project files, personal information, or login credentials.",
    },
    {
      heading: "URLs you choose to inspect",
      body: "Social Inspect fetches a URL you enter from your own device so it can show the OG tags, favicons, and previews that search engines and social networks see. We do not receive or log the URLs you inspect. The website you inspect receives an ordinary request from your device, and that site's own privacy policy applies to it.",
    },
    {
      heading: "The local MCP bridge",
      body: "Screenshot Studio can expose an experimental MCP endpoint bound to 127.0.0.1. It has no authentication and an open CORS policy, so keep it on your own machine and treat boards as disposable. The bridge does not phone home. If you connect an agent, that agent or its model provider may receive data under the provider's own terms — this project does not receive it.",
    },
    {
      heading: "Links to other services",
      body: "The site links to GitHub, npm, and other third-party sites. Those services have their own privacy policies, and we do not control what they do with data you give them.",
    },
    {
      heading: "Your choices",
      body: "After installing, every tool works offline. You can block network access for the desktop app, clear this site's local storage to reset the theme, or inspect only URLs you trust. There is no account to close and no data held by us to request or delete.",
    },
    {
      heading: "Changes to this policy",
      body: "We may revise this policy when the tools change. The date at the top of the page always shows the latest version.",
    },
    {
      heading: "Contact",
      body: `For questions about this policy, open an issue at [GitHub issues](${issues}).`,
    },
  ],
} as const;
