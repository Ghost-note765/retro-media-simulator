/**
 * Zero-dependency deterministic JPEG EXIF DateTimeOriginal reader.
 * Extracts shooting date/time (YYYY:MM:DD HH:MM:SS) from imported JPG photos
 * so the retro timestamp/OSD node can imprint the photo's real capture date.
 */

export interface ExifCaptureDate {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function parseExifDateString(raw: string): ExifCaptureDate | null {
  const m = raw.trim().match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (year < 1970 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day, hour, minute };
}

function readAscii(view: DataView, start: number, count: number): string {
  const end = Math.min(view.byteLength, start + count);
  let out = '';
  for (let i = start; i < end; i++) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out;
}

function scanIfdForDate(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean
): { date: ExifCaptureDate | null; exifIfdOffset: number | null } {
  const absIfd = tiffStart + ifdOffset;
  if (absIfd + 2 > view.byteLength) return { date: null, exifIfdOffset: null };

  const entryCount = view.getUint16(absIfd, littleEndian);
  let date: ExifCaptureDate | null = null;
  let exifIfdOffset: number | null = null;

  for (let i = 0; i < entryCount; i++) {
    const entryOff = absIfd + 2 + i * 12;
    if (entryOff + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOff, littleEndian);
    const count = view.getUint32(entryOff + 4, littleEndian);

    if (tag === 0x8769) {
      exifIfdOffset = view.getUint32(entryOff + 8, littleEndian);
    } else if ((tag === 0x9003 || tag === 0x9004 || tag === 0x0132) && count >= 16) {
      const valOff = tiffStart + view.getUint32(entryOff + 8, littleEndian);
      if (valOff + 16 <= view.byteLength) {
        const parsed = parseExifDateString(readAscii(view, valOff, Math.min(32, count)));
        if (parsed) {
          date = parsed;
          if (tag === 0x9003) return { date, exifIfdOffset };
        }
      }
    }
  }
  return { date, exifIfdOffset };
}

export async function readJpegExifDate(file: File): Promise<ExifCaptureDate | null> {
  if (!file.type.includes('jpeg') && !/\.jpe?g$/i.test(file.name)) return null;
  try {
    // Only need the first 128KB of the JPEG for APP1 EXIF headers
    const slice = await file.slice(0, 131072).arrayBuffer();
    const view = new DataView(slice);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) return null;

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      if (view.getUint8(offset) !== 0xff) break;
      const marker = view.getUint8(offset + 1);
      offset += 2;
      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS

      const segLen = view.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > view.byteLength) break;

      if (marker === 0xe1 && segLen > 14) {
        // Check "Exif\0\0"
        if (readAscii(view, offset + 2, 6) === 'Exif') {
          const tiffStart = offset + 8;
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return null;

          const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
          const ifd0 = scanIfdForDate(view, tiffStart, firstIfdOffset, littleEndian);
          if (ifd0.exifIfdOffset !== null) {
            const sub = scanIfdForDate(view, tiffStart, ifd0.exifIfdOffset, littleEndian);
            if (sub.date) return sub.date;
          }
          if (ifd0.date) return ifd0.date;
        }
      }
      offset += segLen;
    }
  } catch {
    // non-fatal
  }
  return null;
}
