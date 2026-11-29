// Product assets are imported, never duplicated, so the site always shows the
// same icon that ships with the desktop app.
import desktopMark from "../../../desktop/frontend/public/app-icon.svg?url";

import brandIcon from "./icons/brand-assets.svg?url";
import socialIcon from "./icons/social-inspect.svg?url";
import expoIcon from "./icons/expo-assets.svg?url";
import studioIcon from "./icons/screenshot-studio.svg?url";
import composeIcon from "./icons/svg-compose.svg?url";
import soundIcon from "./icons/cabra-sound.svg?url";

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
      "A local canvas for Play and App Store listings. Clone scene strips, edit them side by side, export PNGs.",
    meta: "MCP · SQLite · PNG",
    icon: studioIcon,
    color: "#bef264",
    href: `${repo}/tree/main/packages/screenshot-studio`,
    span: "wide",
    featured: true,
  },
  {
    name: "Brand Assets",
    package: "@tigawanna/brand-assets",
    blurb: "Favicons, touch icons, a web manifest, and an OG image from one SVG icon.",
    meta: "FAVICON · OG",
    icon: brandIcon,
    color: "#c4b5fd",
    href: "https://www.npmjs.com/package/@tigawanna/brand-assets",
    span: "narrow",
    featured: false,
  },
  {
    name: "Expo Assets",
    package: "@tigawanna/expo-assets",
    blurb:
      "App icons, Android adaptive and monochrome icons, splash, and an app.json fragment from one logo.",
    meta: "EXPO · ANDROID · IOS",
    icon: expoIcon,
    color: "#fdba74",
    href: "https://www.npmjs.com/package/@tigawanna/expo-assets",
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
    span: "wide",
    featured: true,
  },
  {
    name: "SVG Compose",
    package: "@tigawanna/svg-compose",
    blurb:
      "Import SVG into the live DOM, flatten it into editable shapes, reshape nodes, and export clean SVG or PNG.",
    meta: "SVG · NODES · PNG",
    icon: composeIcon,
    color: "#fda4af",
    href: `${repo}/tree/main/packages/svg-compose`,
    span: "half",
    featured: false,
  },
  {
    name: "Cabra Sound",
    package: "@tigawanna/cabra-sound",
    blurb:
      "182 procedurally generated UI sounds with gesture unlock, persistent mute, and 16-bit WAV export.",
    meta: "WEB AUDIO · WAV",
    icon: soundIcon,
    color: "#5eead4",
    href: "https://www.npmjs.com/package/@tigawanna/cabra-sound",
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
    body: "Drop your icon into a device frame, then clone and drag slices until the story reads right. Layers, copy, and overlays stay editable on one canvas — export the PNGs when it looks good.",
    points: ["Device frames", "Live layers", "One-click export"],
    image: screenshot("screenshot-studio.png"),
    alt: "Screenshot Studio canvas with a five-slice phone strip being edited",
  },
  {
    tool: "Social Inspect",
    caption: "Fixes · copy-ready HTML and prompts",
    title: "Find the broken card before anyone shares the link.",
    body: "Inspect any URL and get a scored checklist of what search and social networks actually see. Each issue comes with the exact HTML to paste and a prompt you can hand straight to an agent.",
    points: ["Score out of 100", "Copy-ready fixes", "Agent prompts"],
    image: screenshot("social-inspect-suggestions.png"),
    alt: "Social Inspect fixes tab listing suggested metadata fixes",
  },
  {
    tool: "Icon Compose",
    caption: "Canvas · editable SVG nodes",
    title: "Edit an icon as shapes, not as a file.",
    body: "Import SVG into the live DOM and work with real nodes: morph corners, rotate, scale, and stack paths. What you see on the canvas is what you export — no round-trip through another app.",
    points: ["Live nodes", "Morph and rotate", "SVG + PNG export"],
    image: screenshot("icon-composer.png"),
    alt: "Icon Compose editor with editable shapes and an inspector panel",
  },
  {
    tool: "Brand Assets",
    caption: "Visual OG editor · 1200 × 630",
    title: "Design the link preview, not just the logo.",
    body: "The OG editor puts text, shapes, and imagery over your brand colours. Move a layer, swap an image, or start from a template — then export the card at the size every network expects.",
    points: ["Layer editor", "Templates", "1200 × 630 PNG"],
    image: screenshot("og-image-editor.png"),
    alt: "Brand Assets visual OG image editor showing a layered card design",
  },
  {
    tool: "Screenshot Studio",
    caption: "Preview · all slices at once",
    title: "Review the whole strip before you export.",
    body: "Preview every slice side by side in board order. Check the sequence, spacing, and copy in one pass, then jump back to the canvas for whichever slice needs another go.",
    points: ["Board order", "Side-by-side review", "Zoom and pan"],
    image: screenshot("screenshot-studio-review.png"),
    alt: "Screenshot Studio preview showing all five slices side by side",
  },
  {
    tool: "Social Inspect",
    caption: "Previews · eight networks",
    title: "See the same URL everywhere at once.",
    body: "Google, X, Facebook, Discord, LinkedIn, WhatsApp, Slack, Telegram — see how each one renders the same page. Spot the missing image or the truncated title before launch, not after.",
    points: ["8 preview targets", "Favicons and tags", "Local inspection"],
    image: screenshot("social-inspect.png"),
    alt: "Social Inspect previews tab with the X/Twitter card selected",
  },
  {
    tool: "Settings",
    caption: "Appearance · custom accent",
    title: "Make the workspace yours.",
    body: "Light, dark, pitch black, or follow your device. Pick one accent and it flows through the shell, every tool, buttons, and focus rings — then scale text and controls to fit your screen.",
    points: ["Four base themes", "Custom accents", "Text and UI scaling"],
    image: screenshot("custom-theme.png"),
    alt: "Settings screen showing a custom red theme with saved presets",
  },
  {
    tool: "Settings",
    caption: "Colour picker · saved presets",
    title: "Tune the palette until it feels right.",
    body: "Open the picker, try an accent, and save the result as a preset. Your custom themes stay in the app, and switching back to one is a single click.",
    points: ["Colour picker", "Saved presets", "One-click switch"],
    image: screenshot("theme-editor.png"),
    alt: "Settings screen with the colour picker open on a purple accent",
  },
  {
    tool: "MCP",
    caption: "Configuration · local tool bridge",
    title: "Give your agent the whole toolbox.",
    body: "Copy a ready-made MCP config for the Wails app or the headless studio, then let an agent create assets inside your project. The bridge is local-only and exposes every tool with a description.",
    points: ["25 nested tools", "Copy-ready config", "Local only"],
    image: screenshot("mcp-settings.png"),
    alt: "MCP settings screen with copy-ready server configuration",
  },
];

export const capabilities = ["Runs locally", "No uploads", "npx + CLI", "Desktop app"];

export const steps = [
  {
    number: "01",
    title: "Start with one logo",
    body: "Drop a single SVG or PNG into the tool that needs it.",
    icon: brandIcon,
  },
  {
    number: "02",
    title: "Generate the sets",
    body: "Brand kit and Expo assets land in your project, config included.",
    icon: expoIcon,
  },
  {
    number: "03",
    title: "Compose the storefront",
    body: "Arrange scene strips for Play and App Store, then export PNGs.",
    icon: studioIcon,
  },
  {
    number: "04",
    title: "Ship with confidence",
    body: "Inspect the published URL and fix the social cards before launch.",
    icon: socialIcon,
  },
];

export const command = `npx @tigawanna/brand-assets --icon ./logo.svg --out ./public --title "My site"
npx @tigawanna/screenshot-studio
pnpm run desktop:dev`;

export const links = {
  github: repo,
  releases: `${repo}/releases`,
  desktopGuide: `${repo}#desktop-app`,
  npm: "https://www.npmjs.com/org/tigawanna",
};
