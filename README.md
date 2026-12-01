# AE Project Downgrader

Downgrade Adobe After Effects (`.aep`) project files from **CC 2024–2027+** to **CC 2023–2026** directly in your browser — **100% locally with zero server uploads**.

Live app: **[https://aedowngrader.bbggss.com](https://aedowngrader.bbggss.com)**

---

## Why Use This?

- **100% Client-Side & Private**: All binary parsing, validation, and patching happen in browser memory via `File.arrayBuffer()` and `Uint8Array`. Your `.aep` files never leave your computer and no network requests are made during conversion.
- **No After Effects Install Required**: Works on any OS even if you don't have the newer version of After Effects installed to run *Save a Copy As*.
- **Full RIFX Chunk Verification**: Instead of blind hex search-and-replace, the engine traverses the entire `RIFX` / `Egg!` chunk tree (handling `LIST 'btdk'` Cos payloads safely) and re-verifies the output before letting you download.
- **Compatibility Scanner**: Checks layer data struct sizes (`ldta`) and warns you if your project references features that behave differently in older versions (e.g., native 3D models or Essential Properties Text Document).

---

## Supported Versions

| Source Project | Supported Target Versions | Default Target | Status |
| :--- | :--- | :--- | :--- |
| **AE 2027** (`27.0`, `0x0062`) | CC 2023, CC 2024, CC 2025, CC 2026 | **CC 2023** | Supported |
| **AE 2026** (`26.x`, `0x0061`) | CC 2023, CC 2024, CC 2025 | **CC 2023** | Supported |
| **AE 2025** (`25.x`, `0x0060`) | CC 2023, CC 2024 | **CC 2023** | Supported |
| **AE 2024** (`24.x`, `0x005f`) | CC 2023 | **CC 2023** | Supported |
| **AE 2023** (`23.x`, `0x005e`) | — | — | Already CC 2023 |
| **AE 2022 & older** (`≤ 0x005d`) | — | — | Not supported (different `ldta` struct size) |

> **Note:** XML project files (`.aepx`) are rejected with a clear message — save your project as a standard binary `.aep` file first.

---

## How It Works Under the Hood

1. **Dynamic Header Inspection**: Locates top-level `svap` (optional) and `head` chunks inside the big-endian `RIFX` (`Egg!`) container and decodes the packed 32-bit `appVersion` bitfield.
2. **Non-Destructive Patching**:
   - Updates `svap` (if present) and `head` (`formatMajor`, `formatRev`, `appVersion`) to Adobe's exact target `BEE_VersionRecord` values.
   - Updates `Adobe After Effects 20XX (` strings **only** in the trailing XMP metadata packet (`offset >= rifxEnd`), leaving internal render log paths inside `LRdr` untouched and keeping byte length 100% identical.
3. **Output Integrity Check**: Re-parses the patched buffer from byte `0` to `rifxEnd` and confirms identical chunk count, byte length, and target version fields before unlocking the **Download** button (`<original_name>_CC <year>(downgraded).aep`).

---

## Project Structure

- [`index.html`](index.html) — Single-screen vertical 3-step Neo-Brutalism UI
- [`style.css`](style.css) — Zero-dependency responsive Neo-Brutalism stylesheet
- [`app.js`](app.js) — Browser file handling, state transitions, and Blob download
- [`aep-downgrader.js`](aep-downgrader.js) — DOM-free ES module for RIFX parsing, version decoding, and patching
- [`aep-downgrader.test.mjs`](aep-downgrader.test.mjs) — Node.js built-in test suite (`node --test`)
- [`CNAME`](CNAME) — Custom domain configuration (`aedowngrader.bbggss.com`)

---

## Local Development & Testing

Requires Node.js 18+ (zero npm dependencies):

```bash
# Run unit & binary integration tests
node --test aep-downgrader.test.mjs

# Serve locally
python3 -m http.server 8765
```

---

## Disclaimer

Always keep a backup of your original `.aep` file. This is an independent open-source utility and is not affiliated with or endorsed by Adobe Inc.
