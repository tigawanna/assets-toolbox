import type { LegalDocument } from "./types";

const issues = "https://github.com/tigawanna/assets-toolbox/issues";

export const termsOfService: LegalDocument = {
  title: "Terms of Service",
  lastUpdated: "November 30, 2026",
  intro:
    "These terms cover the assets-toolbox website, the published npm packages, and the desktop app. The tools are free and local: you own what you create, and you decide what to do with it.",
  sections: [
    {
      heading: "The tools",
      body: "assets-toolbox provides six tools — Brand Assets, Social Inspect, Expo Assets, Screenshot Studio, SVG Compose, and Cabra Sound — as npm packages and together in a Wails desktop application. The website is a static landing page and documentation; it does not host or run the tools for you.",
    },
    {
      heading: "Your assets",
      body: "You keep ownership of the SVGs, images, boards, screenshots, sound files, and other assets you import or create with the tools. They are processed on your device and are not uploaded to us. You are responsible for having the rights to any source material you use and for the final files you ship.",
    },
    {
      heading: "No accounts, no subscriptions",
      body: "There is no sign-up, sign-in, dashboard, or subscription — now or later. We do not collect login information, and there is nothing to cancel. The desktop app and the packages are free to use.",
    },
    {
      heading: "Open source",
      body: "The source for the website, packages, and desktop app lives in the public repository at [github.com/tigawanna/assets-toolbox](https://github.com/tigawanna/assets-toolbox). The published packages are MIT licensed. You may fork, modify, and self-host them under that licence.",
    },
    {
      heading: "Third-party services",
      body: "Downloads come from npm and GitHub Releases, and the landing page is served by GitHub Pages; their terms apply to those services. When you use Social Inspect, you choose the URL that is fetched. If you connect an agent through the MCP bridge, requests to a model provider are governed by that provider's terms, not ours.",
    },
    {
      heading: "Experimental MCP bridge",
      body: "The Screenshot Studio MCP endpoint is experimental and not production ready. Tool names and schemas may change, there is no authentication, and CORS is open. Keep it bound to 127.0.0.1 and treat boards as disposable.",
    },
    {
      heading: "Acceptable use",
      body: "Do not use the tools to break the law, infringe someone else's rights, or probe systems you do not own. Do not upload or distribute material you have no right to use, and do not use the local endpoint to expose services on your network to others.",
    },
    {
      heading: "Availability and warranty",
      body: "The tools run locally and continue to work once installed, aside from optional download and update checks. Hosted pages, release artifacts, and package registry entries may change or be unavailable. Everything is provided as-is, without warranty that an asset will be accepted by a particular store, parser, or reviewer. Check your exports before you ship them.",
    },
    {
      heading: "Changes to these terms",
      body: "We may update these terms when the project changes. The date at the top of the page shows the latest revision.",
    },
    {
      heading: "Contact",
      body: `Questions about these terms: [GitHub issues](${issues}).`,
    },
  ],
} as const;
