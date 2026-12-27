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
