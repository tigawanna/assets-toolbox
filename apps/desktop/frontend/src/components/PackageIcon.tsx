import {
  AudioWaveform,
  Frame,
  GalleryHorizontalEnd,
  Monitor,
  Palette,
  Scan,
  Shapes,
  Smartphone,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

import type { PackageIconName } from "../lib/catalog";

const icons: Record<PackageIconName, LucideIcon> = {
  shapes: Shapes,
  scan: Scan,
  swatchbook: Palette,
  card: GalleryHorizontalEnd,
  device: Smartphone,
  frame: Frame,
  monitor: Monitor,
  waveform: AudioWaveform,
  sparkles: Sparkles,
};

export function PackageIcon({ name, size = 24 }: { name: PackageIconName; size?: number }) {
  const Icon = icons[name];
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" focusable="false" />;
}
