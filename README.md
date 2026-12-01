# AE Project Downgrader

Downgrade Adobe After Effects (`.aep`) project files from CC 2024–2027+ to **CC 2023–2026** directly in your browser — 100% locally with zero server uploads.

Live site: [https://aedowngrader.bbggss.com](https://aedowngrader.bbggss.com)

## Features

- **100% Client-Side**: Uses `File.arrayBuffer()` and `Uint8Array` in browser memory; files never leave your device.
- **RIFX Integrity & Compatibility Scanner**: Validates the full `RIFX` / `Egg!` chunk tree, checks layer struct sizes (`ldta` = 164B), and warns about version-sensitive features (native 3D models, Essential Properties Text Document, `tdui` stream IDs).
- **Exact Adobe Version Mapping**: Patches `svap`, `head` (`formatMajor`, `formatRev`, `appVersion`), and trailing XMP metadata using values verified against After Effects' binary version table (`BEE_VersionRecord`).
- **Auto-Download Workflow**: Automatically downloads `<name>_CC 2023(downgraded).aep` upon conversion.

## Local Development & Tests

```bash
# Run unit & binary integration tests (Node.js 18+)
node --test aep-downgrader.test.mjs

# Serve locally
python3 -m http.server 8765
```
