import { createRequire } from "node:module";
import {
  ImageMagick,
  initializeImageMagick,
  MagickColors,
  MagickFormat,
} from "@imagemagick/magick-wasm";
import { MAX_EVIDENCE_BYTES, normalizeEvidence } from "./image.ts";

const require = createRequire(import.meta.url);
await initializeImageMagick(
  await Deno.readFile(require.resolve("@imagemagick/magick-wasm/magick.wasm")),
);

function fixture(format: MagickFormat) {
  return ImageMagick.read(
    MagickColors.Red,
    30,
    30,
    (image) => image.write(format, (bytes) => Uint8Array.from(bytes)),
  );
}

async function expectRejected(bytes: Uint8Array, expected: string) {
  try {
    await normalizeEvidence(bytes);
  } catch (error) {
    if (error instanceof Error && error.message === expected) return;
    throw error;
  }
  throw new Error("Unexpected acceptance");
}

Deno.test("decodes and re-encodes actual PNG, JPEG and WEBP; rejects truncated images", async () => {
  for (
    const [format, expected] of [
      [MagickFormat.Png, "image/png"],
      [MagickFormat.Jpeg, "image/jpeg"],
      [MagickFormat.WebP, "image/webp"],
    ] as const
  ) {
    const bytes = fixture(format);
    const image = await normalizeEvidence(bytes);
    if (image.contentType !== expected || !image.bytes.length) {
      throw new Error("Incorrect image type");
    }
    await expectRejected(bytes.slice(0, bytes.length - 7), "EVIDENCE_INVALID");
  }
});

Deno.test("rejects non-image bytes and oversize before decoding", async () => {
  await expectRejected(
    new TextEncoder().encode("not an image"),
    "EVIDENCE_INVALID",
  );
  await expectRejected(
    new Uint8Array(MAX_EVIDENCE_BYTES + 1),
    "EVIDENCE_TOO_LARGE",
  );
});

Deno.test("rejects a damaged PNG even when its file signature and end marker are intact", async () => {
  const valid = fixture(MagickFormat.Png);
  const damaged = new Uint8Array(36);
  damaged.set(valid.subarray(0, 24), 0);
  damaged.set(valid.subarray(-12), 24);
  await expectRejected(damaged, "EVIDENCE_INVALID");
});
