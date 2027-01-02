# Decoder distribution

These files are unmodified ImageMagick WASM 0.0.47 distribution files under the included LICENSE and NOTICE, except for the lossless gzip and base64 encoding of its x86 WebAssembly asset. No x64 asset or UMD wrapper is included. The ES module receives the original decoded WASM bytes.

| Local file | npm package source |
| --- | --- |
| magick.js | dist/index.js |
| magick.d.ts | dist/index.d.ts |
| magick-wasm-gzip.js | dist/x86/magick.wasm, gzip level 9 and base64 inside an ES module |

The uncompressed module SHA-256 is c4a8388424d5cd4989918ac953bb977d6c7ddccc1a76ad2a95fe3eeda86c0157. The gzip file SHA-256 is 4ba62700ffeb2c88cf082dd22006d2e5d4d8c5705e5d6f9ba9cf926a876cfc9d.

Trailing whitespace in NOTICE is normalized; the notices are otherwise retained.
