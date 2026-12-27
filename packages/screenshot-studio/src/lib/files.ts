export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Suffix repeated names, so files saved into one folder never overwrite each other. */
export function uniqueFileNames<T extends { name: string }>(entries: T[]): T[] {
  const used = new Set<string>();
  return entries.map((entry) => {
    const slash = entry.name.lastIndexOf("/");
    const dot = entry.name.lastIndexOf(".");
    const hasExtension = dot > slash;
    const base = hasExtension ? entry.name.slice(0, dot) : entry.name;
    const extension = hasExtension ? entry.name.slice(dot) : "";
    let name = entry.name;
    let suffix = 2;
    while (used.has(name.toLowerCase())) {
      name = `${base}-${suffix}${extension}`;
      suffix += 1;
    }
    used.add(name.toLowerCase());
    return { ...entry, name };
  });
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const encoded = comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Encode file bytes as a data URL so a host can persist them itself. */
export function bytesDataUrl(mime: string, bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4_000);
}
