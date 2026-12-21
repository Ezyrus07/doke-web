// @ts-types="./vendor/magick.d.ts"
import {
  ImageMagick,
  initializeImageMagick,
  MagickFormat,
  ResourceLimits,
} from "./vendor/magick.js";
import compressedWasm from "./vendor/magick-wasm-gzip.js";

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;
let ready: Promise<void> | undefined;

function identify(bytes: Uint8Array) {
  const has = (offset: number, prefix: number[]) =>
    prefix.every((byte, index) => bytes[offset + index] === byte);
  if (
    has(0, [137, 80, 78, 71, 13, 10, 26, 10]) &&
    has(bytes.length - 12, [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])
  ) {
    return {
      format: MagickFormat.Png,
      contentType: "image/png",
      extension: "png",
    };
  }
  if (has(0, [255, 216, 255]) && has(bytes.length - 2, [255, 217])) {
    return {
      format: MagickFormat.Jpeg,
      contentType: "image/jpeg",
      extension: "jpg",
    };
  }
  if (
    bytes.length >= 12 && has(0, [82, 73, 70, 70]) &&
    has(8, [87, 69, 66, 80]) &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
            4,
            true,
          ) + 8 === bytes.length
  ) {
    return {
      format: MagickFormat.WebP,
      contentType: "image/webp",
      extension: "webp",
    };
  }
  return null;
}

export function loadEvidenceDecoder() {
  // Embedding makes this identical when the worker runs from an ESZIP without source files.
  ready ??= Promise.resolve().then(async () => {
    const encoded = atob(compressedWasm);
    const compressed = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i++) {
      compressed[i] = encoded.charCodeAt(i);
    }
    const response = new Response(
      new Blob([compressed]).stream().pipeThrough(
        new DecompressionStream("gzip"),
      ),
    );
    await initializeImageMagick(new Uint8Array(await response.arrayBuffer()));
    ResourceLimits.width = 8192n;
    ResourceLimits.height = 8192n;
    ResourceLimits.area = BigInt(MAX_PIXELS);
    ResourceLimits.memory = 96n * 1024n * 1024n;
    ResourceLimits.maxMemoryRequest = 96n * 1024n * 1024n;
    ResourceLimits.disk = 0n;
    ResourceLimits.listLength = 2n;
  }).catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

export async function normalizeEvidence(bytes: Uint8Array) {
  if (bytes.length > MAX_EVIDENCE_BYTES) {
    throw new RangeError("EVIDENCE_TOO_LARGE");
  }
  const type = identify(bytes);
  if (!type) throw new TypeError("EVIDENCE_INVALID");
  await loadEvidenceDecoder();

  let normalized: Uint8Array;
  try {
    normalized = ImageMagick.readCollection(bytes, type.format, (frames) => {
      const image = frames[0];
      if (
        frames.length !== 1 || !image || image.width * image.height > MAX_PIXELS
      ) {
        throw new TypeError("EVIDENCE_INVALID");
      }
      image.autoOrient();
      image.strip();
      return image.write(type.format, (encoded) => Uint8Array.from(encoded));
    });
  } catch {
    throw new TypeError("EVIDENCE_INVALID");
  }
  if (!normalized.length || normalized.length > MAX_EVIDENCE_BYTES) {
    throw new RangeError("EVIDENCE_TOO_LARGE");
  }
  return { ...type, bytes: normalized };
}
