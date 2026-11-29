// Product assets are imported, never duplicated, so the site always shows the
// same banners and icons that ship with the packages.
import toolboxBanner from "../../../../assets/banner.svg";
import desktopMark from "../../desktop/frontend/public/app-icon.svg";

import brandIcon from "./icons/brand-assets.svg";
import socialIcon from "./icons/social-inspect.svg";
import expoIcon from "./icons/expo-assets.svg";
import studioIcon from "./icons/screenshot-studio.svg";
import composeIcon from "./icons/svg-compose.svg";
import soundIcon from "./icons/cabra-sound.svg";

import brandBanner from "../../../../packages/brand-assets/assets/banner.svg";
import socialBanner from "../../../../packages/social-inspect/assets/banner.svg";
import expoBanner from "../../../../packages/expo-assets/assets/banner.svg";
import studioBanner from "../../../../packages/screenshot-studio/assets/banner.svg";
import composeBanner from "../../../../packages/svg-compose/assets/banner.svg";
import soundBanner from "../../../../packages/cabra-sound/assets/banner.svg";

const repo = "https://github.com/tigawanna/assets-toolbox";

export const hero = {
  banner: toolboxBanner,
  mark: desktopMark,
};

export const tools = [
  {
    name: "Screenshot Studio",
    package: "@tigawanna/screenshot-studio",
    blurb: "A local canvas for Play and App Store listings. Clone scene strips, edit them side by side, export PNGs.",
    meta: "MCP · SQLite · PNG",
    icon: studioIcon,
    banner: studioBanner,
    color: "#bef264",
    href: `${repo}/tree/main/packages/screenshot-studio`,
    featured: true,
  },
  {
    name: "Brand Assets",
    package: "@tigawanna/brand-assets",
    blurb: "Favicons, touch icons, a web manifest, and an OG image from one SVG icon.",
    meta: "FAVICON · OG",
    icon: brandIcon,
    banner: brandBanner,
    color: "#c4b5fd",
    href: "https://www.npmjs.com/package/@tigawanna/brand-assets",
    featured: false,
  },
  {
    name: "Expo Assets",
    package: "@tigawanna/expo-assets",
    blurb: "App icons, Android adaptive and monochrome icons, splash, and an app.json fragment from one logo.",
    meta: "EXPO · ANDROID · IOS",
    icon: expoIcon,
    banner: expoBanner,
    color: "#fdba74",
    href: "https://www.npmjs.com/package/@tigawanna/expo-assets",
    featured: false,
  },
  {
    name: "Social Inspect",
    package: "@tigawanna/social-inspect",
    blurb: "See any URL the way Google, X, Slack, and Discord see it. OG tags, favicons, and a scored checklist.",
    meta: "OG · FAVICONS · SCORE",
    icon: socialIcon,
    banner: socialBanner,
    color: "#7dd3fc",
    href: "https://www.npmjs.com/package/@tigawanna/social-inspect",
    featured: true,
  },
  {
    name: "SVG Compose",
    package: "@tigawanna/svg-compose",
    blurb: "Import SVG into the live DOM, flatten it into editable shapes, reshape nodes, and export clean SVG or PNG.",
    meta: "SVG · NODES · PNG",
    icon: composeIcon,
    banner: composeBanner,
    color: "#fda4af",
    href: `${repo}/tree/main/packages/svg-compose`,
    featured: false,
  },
  {
    name: "Cabra Sound",
    package: "@tigawanna/cabra-sound",
    blurb: "182 procedurally generated UI sounds with gesture unlock, persistent mute, and 16-bit WAV export.",
    meta: "WEB AUDIO · WAV",
    icon: soundIcon,
    banner: soundBanner,
    color: "#5eead4",
    href: "https://www.npmjs.com/package/@tigawanna/cabra-sound",
    featured: false,
  },
];

export const capabilities = [
  "Runs locally",
  "No uploads",
  "npx + CLI",
  "Desktop app",
];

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
