export type StoreName = "play" | "app-store";

/** One image slot of a store listing: the size it takes, how many images, and what its files are called. */
export interface PresetChoice {
  store: StoreName;
  id: string;
  label: string;
  width: number;
  height: number;
  /** Fewest and most images the store takes here. */
  min: number;
  max: number;
  /** Slices a new strip starts with. */
  start: number;
  /** What exported file names begin with. */
  file: string;
  hint?: string;
  /** Less common, so menus keep it behind "More sizes". */
  extra?: boolean;
  /** Only on old strips: the store no longer takes this size. */
  retired?: boolean;
}

export interface StoreListing {
  id: StoreName;
  label: string;
  presets: PresetChoice[];
}

/** `file` defaults to the id, and `start` to the fewest images the store takes. */
type Slot = Omit<PresetChoice, "store" | "file" | "start"> & {
  file?: string;
  start?: number;
  /** Replaces the listing's own file prefix. */
  filePrefix?: string;
};

function listing(id: StoreName, label: string, filePrefix: string, slots: Slot[]): StoreListing {
  return {
    id,
    label,
    presets: slots.map(({ filePrefix: ownPrefix, ...slot }) => ({
      ...slot,
      store: id,
      start: slot.start ?? slot.min,
      file: `${ownPrefix ?? filePrefix}-${slot.file ?? slot.id}`,
    })),
  };
}

const LARGE_SCREEN = { min: 4, max: 8 };
/** Play takes 3 to 8 foldable images in total and wants all three shapes, which leaves 6 for any one of them. */
const FOLDABLE = { min: 1, max: 6 };

/**
 * Google Play listing slots, from https://support.google.com/googleplay/android-developer/answer/9866151.
 * The app icon is left out: Expo Assets makes it.
 */
const PLAY = listing("play", "Google Play", "android-play-store", [
  {
    id: "phone-portrait",
    label: "Phone",
    width: 1080,
    height: 1920,
    min: 2,
    max: 8,
    start: 5,
    file: "phone",
  },
  // Play takes 7-inch and 10-inch tablet screenshots only in 9:16 or 16:9.
  {
    id: "tablet-9x16",
    label: "Tablet portrait",
    width: 1440,
    height: 2560,
    ...LARGE_SCREEN,
    hint: "7-inch and 10-inch",
    file: "tablet-portrait",
  },
  {
    id: "tablet-16x9",
    label: "Tablet landscape",
    width: 2560,
    height: 1440,
    ...LARGE_SCREEN,
    hint: "7-inch and 10-inch",
    file: "tablet-landscape",
  },
  {
    id: "chromebook",
    label: "Desktop",
    width: 1920,
    height: 1080,
    ...LARGE_SCREEN,
    hint: "Chromebook",
    file: "desktop",
  },
  {
    id: "foldable-square",
    label: "Foldable square",
    width: 2106,
    height: 2106,
    ...FOLDABLE,
    hint: "inner screen",
  },
  {
    id: "foldable-wide",
    label: "Foldable wide",
    width: 2688,
    height: 2016,
    ...FOLDABLE,
    hint: "inner screen",
  },
  {
    id: "foldable-cover",
    label: "Foldable cover",
    width: 1260,
    height: 2016,
    ...FOLDABLE,
    hint: "outer screen",
  },
  { id: "feature-graphic", label: "Feature graphic", width: 1024, height: 500, min: 1, max: 1 },
  {
    id: "phone-landscape",
    label: "Phone landscape",
    width: 1920,
    height: 1080,
    min: 2,
    max: 8,
    extra: true,
  },
  {
    id: "phone-tall",
    label: "Phone tall",
    width: 1080,
    height: 2400,
    min: 2,
    max: 8,
    hint: "taller than the 9:16 Play asks for",
    extra: true,
  },
  { id: "xr", label: "Android XR", width: 3840, height: 2400, min: 4, max: 8, extra: true },
  {
    id: "wear",
    label: "Wear OS",
    width: 384,
    height: 384,
    min: 1,
    max: 8,
    hint: "no frames or added text",
    extra: true,
  },
  { id: "tv", label: "TV", width: 1920, height: 1080, min: 1, max: 8, extra: true },
  { id: "tv-banner", label: "TV banner", width: 1280, height: 720, min: 1, max: 1, extra: true },
  {
    id: "auto-portrait",
    label: "Car portrait",
    width: 800,
    height: 1280,
    min: 2,
    max: 8,
    extra: true,
  },
  {
    id: "auto-landscape",
    label: "Car landscape",
    width: 1024,
    height: 768,
    min: 2,
    max: 8,
    extra: true,
  },
]);

const APPLE = { min: 1, max: 10, start: 5 };

/**
 * App Store Connect screenshot slots, from
 * https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/.
 * Apple scales the largest iPhone and iPad down for the smaller ones.
 */
const APP_STORE = listing("app-store", "App Store", "ios-app-store", [
  {
    id: "iphone-6-9",
    label: "iPhone 6.9″",
    width: 1320,
    height: 2868,
    ...APPLE,
    hint: "covers smaller iPhones",
    file: "phone",
  },
  {
    id: "ipad-13",
    label: "iPad 13″",
    width: 2064,
    height: 2752,
    ...APPLE,
    hint: "covers smaller iPads",
    file: "tablet",
  },
  {
    id: "mac",
    label: "Mac",
    width: 2880,
    height: 1800,
    ...APPLE,
    filePrefix: "mac-app-store",
    file: "desktop",
  },
  {
    id: "iphone-6-9-landscape",
    label: "iPhone 6.9″ landscape",
    width: 2868,
    height: 1320,
    ...APPLE,
    file: "phone-landscape",
    extra: true,
  },
  {
    id: "ipad-13-landscape",
    label: "iPad 13″ landscape",
    width: 2752,
    height: 2064,
    ...APPLE,
    file: "tablet-landscape",
    extra: true,
  },
  {
    id: "iphone-6-5",
    label: "iPhone 6.5″",
    width: 1284,
    height: 2778,
    ...APPLE,
    file: "phone-6-5",
    extra: true,
  },
  {
    id: "iphone-6-5-landscape",
    label: "iPhone 6.5″ landscape",
    width: 2778,
    height: 1284,
    ...APPLE,
    file: "phone-6-5-landscape",
    extra: true,
  },
  {
    id: "ipad-12-9",
    label: "iPad 12.9″",
    width: 2048,
    height: 2732,
    ...APPLE,
    file: "tablet-12-9",
    extra: true,
  },
  {
    id: "ipad-12-9-landscape",
    label: "iPad 12.9″ landscape",
    width: 2732,
    height: 2048,
    ...APPLE,
    file: "tablet-12-9-landscape",
    extra: true,
  },
]);

/** Every store with ready-made sizes. To add one, write its listing and put it here. */
export const STORE_LISTINGS: readonly StoreListing[] = [PLAY, APP_STORE];

/**
 * Sizes no longer offered. Boards store only the id, so these keep older strips laid out as they were made.
 * Play refuses the 10:16 tablet shape.
 */
const RETIRED = listing("play", "Google Play", "android-play-store", [
  {
    id: "tablet-portrait",
    label: "Tablet portrait (old 10:16)",
    width: 1600,
    height: 2560,
    ...LARGE_SCREEN,
    retired: true,
  },
  {
    id: "tablet-landscape",
    label: "Tablet landscape (old 16:10)",
    width: 2560,
    height: 1600,
    ...LARGE_SCREEN,
    retired: true,
  },
]).presets;

/** Listing sizes the canvas can place. */
export function listPresets(): PresetChoice[] {
  return STORE_LISTINGS.flatMap((store) => store.presets);
}

export function findPreset(store: StoreName, id: string): PresetChoice | undefined {
  return [...listPresets(), ...RETIRED].find(
    (preset) => preset.store === store && preset.id === id,
  );
}

/** The preset of a strip, or a phone-sized stand-in for an id this version does not know. */
export function presetOrDefault(store: StoreName, id: string): PresetChoice {
  return (
    findPreset(store, id) ?? {
      store,
      id,
      label: id,
      width: 1080,
      height: 1920,
      min: 1,
      max: 10,
      start: 1,
      file: id,
    }
  );
}

export function sizeLabel(preset: { width: number; height: number }): string {
  return `${preset.width} × ${preset.height}`;
}

/** How many images a slot takes, such as "2 to 8 images". */
export function countLabel({ min, max }: { min: number; max: number }): string {
  if (max === 1) return "1 image";
  return min === max ? `${max} images` : `${min} to ${max} images`;
}

/** On-canvas size. Device pixels stay on the frame; the board shows a readable stand-in. */
export function displaySize(width: number, height: number): { width: number; height: number } {
  const scale = 280 / 1080;
  return {
    width: Math.max(96, Math.round(width * scale)),
    height: Math.max(64, Math.round(height * scale)),
  };
}
