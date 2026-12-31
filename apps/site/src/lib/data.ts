// Product assets are imported, never duplicated, so the site always shows the
// same icon that ships with the desktop app.
import desktopMark from "../../../desktop/frontend/public/app-icon.svg?url";

import brandIcon from "./icons/brand-assets.svg?url";
import socialIcon from "./icons/social-inspect.svg?url";
import expoIcon from "./icons/expo-assets.svg?url";
import studioIcon from "./icons/screenshot-studio.svg?url";
import composeIcon from "./icons/svg-compose.svg?url";
import soundIcon from "./icons/cabra-sound.svg?url";

import stepComposeIcon from "./icons/step-compose.svg?url";
import stepExpoIcon from "./icons/step-expo.svg?url";
import stepSocialIcon from "./icons/step-social.svg?url";
import stepStudioIcon from "./icons/step-studio.svg?url";

const repo = "https://github.com/tigawanna/assets-toolbox";

// Screenshots live in public/, so go through BASE_URL to keep the GitHub Pages
// subpath (/assets-toolbox/) working in both dev and production.
const screenshot = (file: string) => `${import.meta.env.BASE_URL}screenshots/${file}`;

export const hero = {
  mark: desktopMark,
};

export const stats = [
  { value: "06", label: "simple, pragmatic tools in one place", mono: false },
  { value: "npx", label: "run one tool with no install", mono: true },
  { value: "15 MB", label: "desktop app with all six", mono: false },
  { value: "00", label: "subscriptions, ever", mono: false },
];

export const tools = [
  {
    name: "Screenshot Studio",
    package: "@tigawanna/screenshot-studio",
    blurb:
      "A free Play Store and App Store screenshot generator. Clone scene strips, edit them side by side, export PNGs.",
    meta: "MCP · SQLite · PNG",
    icon: studioIcon,
    color: "#bef264",
    href: `${repo}/tree/main/packages/screenshot-studio`,
    command: "npx @tigawanna/screenshot-studio",
    span: "wide",
    featured: true,
  },
  {
    name: "Brand Assets",
    package: "@tigawanna/brand-assets",
    blurb:
      "A free favicon and OG image generator: touch icons, a web manifest, and an OG card from one SVG.",
    meta: "FAVICON · OG",
    icon: brandIcon,
    color: "#c4b5fd",
    href: "https://www.npmjs.com/package/@tigawanna/brand-assets",
    command: "npx @tigawanna/brand-assets --icon ./logo.svg --out ./public",
    span: "narrow",
    featured: false,
  },
  {
    name: "Expo Assets",
    package: "@tigawanna/expo-assets",
    blurb:
      "A free Expo icon and splash screen generator: app icons, Android adaptive and monochrome icons, and an app.json fragment from one logo.",
    meta: "EXPO · ANDROID · IOS",
    icon: expoIcon,
    color: "#fdba74",
    href: "https://www.npmjs.com/package/@tigawanna/expo-assets",
    command: "npx @tigawanna/expo-assets --icon ./logo.svg --out ./assets/images",
    span: "narrow",
    featured: false,
  },
  {
    name: "Social Inspect",
    package: "@tigawanna/social-inspect",
    blurb:
      "See any URL the way Google, X, Slack, and Discord see it. OG tags, favicons, and a scored checklist.",
    meta: "OG · FAVICONS · SCORE",
    icon: socialIcon,
    color: "#7dd3fc",
    href: "https://www.npmjs.com/package/@tigawanna/social-inspect",
    command: "npx @tigawanna/social-inspect https://example.com",
    span: "wide",
    featured: true,
  },
  {
    name: "SVG Compose",
    package: "@tigawanna/svg-compose",
    blurb:
      "A free icon editor: import SVG into the live DOM, reshape nodes, and export clean SVG or PNG.",
    meta: "SVG · NODES · PNG",
    icon: composeIcon,
    color: "#fda4af",
    href: `${repo}/tree/main/packages/svg-compose`,
    // No CLI binary in this package; this is its documented local command.
    command: "pnpm --filter @tigawanna/svg-compose dev",
    span: "half",
    featured: false,
  },
  {
    name: "Cabra Sound",
    package: "@tigawanna/cabra-sound",
    blurb:
      "A free UI sound generator with 182 procedurally generated sounds, persistent mute, and 16-bit WAV export.",
    meta: "WEB AUDIO · WAV",
    icon: soundIcon,
    color: "#5eead4",
    href: "https://www.npmjs.com/package/@tigawanna/cabra-sound",
    command: "npx @tigawanna/cabra-sound studio",
    span: "half",
    featured: false,
  },
];

// Alternating explainer / screenshot rows for the Showcase section.
export const features = [
  {
    tool: "Screenshot Studio",
    caption: "Canvas · five-slice phone strip",
    title: "Lay out a store listing, slice by slice.",
    body: "Drop your icon into a device frame, then clone and drag slices until the story reads right. Layers, copy, and overlays stay editable on one canvas. Export the PNGs when it looks good.",
    image: screenshot("screenshot-studio.png"),
    alt: "Screenshot Studio canvas with a five-slice phone strip being edited",
  },
  {
    tool: "Social Inspect",
    caption: "Fixes · copy-ready HTML and prompts",
    title: "Find the broken card before anyone shares the link.",
    body: "Inspect any URL and get a scored checklist of what search and social networks actually see. Each issue comes with the exact HTML to paste and a prompt you can hand straight to an agent.",
    image: screenshot("social-inspect-suggestions.png"),
    alt: "Social Inspect fixes tab listing suggested metadata fixes",
  },
  {
    tool: "Icon Compose",
    caption: "Canvas · editable SVG nodes",
    title: "Edit an icon as shapes, not as a file.",
    body: "Import SVG into the live DOM and work with real nodes: morph corners, rotate, scale, and stack paths. What you see on the canvas is what you export. No round-trip through another app.",
    image: screenshot("icon-composer.png"),
    alt: "Icon Compose editor with editable shapes and an inspector panel",
  },
  {
    tool: "Brand Assets",
    caption: "Visual OG editor · 1200 × 630",
    title: "Design the link preview, not just the logo.",
    body: "The OG editor puts text, shapes, and imagery over your brand colours. Move a layer, swap an image, or start from a template, then export the card at the size every network expects.",
    image: screenshot("og-image-editor.png"),
    alt: "Brand Assets visual OG image editor showing a layered card design",
  },
  {
    tool: "Screenshot Studio",
    caption: "Preview · all slices at once",
    title: "Review the whole strip before you export.",
    body: "Preview every slice side by side in board order. Check the sequence, spacing, and copy in one pass, then jump back to the canvas for whichever slice needs another go.",
    image: screenshot("screenshot-studio-review.png"),
    alt: "Screenshot Studio preview showing all five slices side by side",
  },
  {
    tool: "Social Inspect",
    caption: "Previews · eight networks",
    title: "See the same URL everywhere at once.",
    body: "Google, X, Facebook, Discord, LinkedIn, WhatsApp, Slack, Telegram. See how each one renders the same page. Spot the missing image or the truncated title before launch, not after.",
    image: screenshot("social-inspect.png"),
    alt: "Social Inspect previews tab with the X/Twitter card selected",
  },
  {
    tool: "Settings",
    caption: "Appearance · custom palette",
    title: "Make the workspace yours.",
    body: "Light, dark, pitch black, or follow your device. Tune the accent and the button colour separately, save and rename presets, then scale text and controls to fit your screen.",
    image: screenshot("custom-theme.png"),
    alt: "Settings screen showing a custom olive theme with accent, primary, background and text colours and saved presets",
  },
  {
    tool: "Settings",
    caption: "Colour picker · saved presets",
    title: "Tune the palette until it feels right.",
    body: "Open the picker, try an accent, and save the result as a preset. Your custom themes stay in the app, and switching back to one is a single click.",
    image: screenshot("theme-editor.png"),
    alt: "Settings screen with the colour picker open on a purple accent",
  },
  {
    tool: "MCP",
    caption: "Configuration · local tool bridge",
    title: "Give your agent the whole toolbox.",
    body: "Copy a ready-made MCP config for the Wails app or the headless studio, then let an agent create assets inside your project. The bridge is local-only and exposes every tool with a description.",
    image: screenshot("mcp-settings.png"),
    alt: "MCP settings screen with copy-ready server configuration",
  },
];

export const capabilities = ["Runs locally", "No uploads", "npx + CLI", "Desktop app"];

export const steps = [
  {
    number: "01",
    title: "Start with one icon",
    body: "Drop in an SVG, compose the mark, then let Brand Assets turn it into a full brand kit.",
    icon: stepComposeIcon,
  },
  {
    number: "02",
    title: "Grow the app set",
    body: "Turn that mark into Expo icons and splash screens if you're shipping an app, then make an OG image worth sharing.",
    icon: stepExpoIcon,
  },
  {
    number: "03",
    title: "Dress the listings",
    body: "Compose Play and App Store strips from the same assets and export every slice at the right size.",
    icon: stepStudioIcon,
  },
  {
    number: "04",
    title: "Check, then ship",
    body: "Inspect the published URL's social cards, attach a few sounds if you fancy, and launch.",
    icon: stepSocialIcon,
  },
];

// Everything the footer offers: one command per CLI tool, plus the desktop app.
export const installCommands = [
  "curl -fsSL https://raw.githubusercontent.com/tigawanna/assets-toolbox/main/scripts/install.sh | sh",
  "npx @tigawanna/brand-assets --icon ./logo.svg --out ./public",
  "npx @tigawanna/expo-assets --icon ./logo.svg --out ./assets/images",
  "npx @tigawanna/screenshot-studio",
  "npx @tigawanna/social-inspect https://example.com",
  "npx @tigawanna/cabra-sound studio",
];

const installerRepo = "https://github.com/tigawanna/app-installer";
const installerFiles = `${installerRepo}/releases/latest/download`;

// App Installer: a small program that installs, updates and removes the desktop apps.
export const installer = {
  help: `${installerRepo}#open-it-the-first-time`,
  downloads: [
    { platform: "Windows", href: `${installerFiles}/app-installer-windows-amd64.exe` },
    { platform: "macOS", href: `${installerFiles}/app-installer-darwin-universal.zip` },
    { platform: "Linux", href: `${installerFiles}/app-installer-linux-amd64` },
  ],
};

export const links = {
  github: repo,
  releases: `${repo}/releases`,
  desktopGuide: `${repo}#desktop-app`,
  npm: "https://www.npmjs.com/org/tigawanna",
  issues: `${repo}/issues`,
  newIssue: `${repo}/issues/new`,
  pulls: `${repo}/pulls`,
};
