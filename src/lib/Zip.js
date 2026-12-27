const UTF8 = new TextEncoder();

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function write16(view, offset, value) {
  view.setUint16(offset, value, true);
}

function write32(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}

function normalizeEntryPath(value) {
  const path = String(value ?? "").replace(/\\/g, "/");
  const segments = path.split("/");
  if (
    !path ||
    path.startsWith("/") ||
    /^[a-z]:/i.test(path) ||
    path.includes("\0") ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error("ZIP entries must have a safe, relative file path.");
  }
  return path;
}

// Creates a standards-compliant ZIP archive using the "stored" method.
// Keeping this dependency-free means project export works in the browser
// without a separate ZIP package.
export function createZip(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("At least one file is required to create a ZIP archive.");
  }
  if (entries.length > 0xffff) throw new Error("Too many files for a ZIP archive.");

  const localParts = [];
  const centralParts = [];
  const seenPaths = new Set();
  let localOffset = 0;

  for (const entry of entries) {
    const path = normalizeEntryPath(entry?.path);
    if (seenPaths.has(path)) throw new Error(`Duplicate ZIP entry path: ${path}`);
    seenPaths.add(path);

    const nameBytes = UTF8.encode(path);
    const contentBytes = UTF8.encode(String(entry.content ?? ""));
    if (nameBytes.length > 0xffff || contentBytes.length > 0xffffffff) {
      throw new Error(`File is too large to export: ${path}`);
    }

    const localRecordSize = 30 + nameBytes.length + contentBytes.length;
    if (localOffset + localRecordSize > 0xffffffff) {
      throw new Error("Project is too large for a standard ZIP archive.");
    }

    const checksum = crc32(contentBytes);
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    write32(localView, 0, 0x04034b50);
    write16(localView, 4, 20);
    write16(localView, 6, 0x0800);
    write16(localView, 8, 0);
    write16(localView, 10, 0);
    write16(localView, 12, 0x0021);
    write32(localView, 14, checksum);
    write32(localView, 18, contentBytes.length);
    write32(localView, 22, contentBytes.length);
    write16(localView, 26, nameBytes.length);
    write16(localView, 28, 0);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    write32(centralView, 0, 0x02014b50);
    write16(centralView, 4, 20);
    write16(centralView, 6, 20);
    write16(centralView, 8, 0x0800);
    write16(centralView, 10, 0);
    write16(centralView, 12, 0);
    write16(centralView, 14, 0x0021);
    write32(centralView, 16, checksum);
    write32(centralView, 20, contentBytes.length);
    write32(centralView, 24, contentBytes.length);
    write16(centralView, 28, nameBytes.length);
    write16(centralView, 30, 0);
    write16(centralView, 32, 0);
    write16(centralView, 34, 0);
    write16(centralView, 36, 0);
    write32(centralView, 38, 0);
    write32(centralView, 42, localOffset);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, contentBytes);
    centralParts.push(centralHeader);
    localOffset += localRecordSize;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  if (centralSize > 0xffffffff) throw new Error("Project is too large for a standard ZIP archive.");

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  write32(endView, 0, 0x06054b50);
  write16(endView, 4, 0);
  write16(endView, 6, 0);
  write16(endView, 8, entries.length);
  write16(endView, 10, entries.length);
  write32(endView, 12, centralSize);
  write32(endView, 16, localOffset);
  write16(endView, 20, 0);

  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

export function downloadBlob(blob, filename) {
  if (!(blob instanceof Blob)) throw new TypeError("A Blob is required for download.");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename || "project.zip";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
