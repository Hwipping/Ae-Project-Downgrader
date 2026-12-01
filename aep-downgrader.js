/**
 * Pure client-side After Effects (.aep) RIFX binary inspector and downgrader.
 * Verified against Adobe After Effects BEE.dylib BEE_VersionRecord and U.dylib _U_AsciiVersion.
 */

export const AE_TARGETS = Object.freeze({
  2023: {
    year: 2023,
    label: "CC 2023",
    versionStr: "23.6",
    formatMajor: 0x005e,
    formatRev: 0x0009,
    appVersion: 0x0bbb0637,
  },
  2024: {
    year: 2024,
    label: "CC 2024",
    versionStr: "24.6",
    formatMajor: 0x005f,
    formatRev: 0x0006,
    appVersion: 0x0f830641,
  },
  2025: {
    year: 2025,
    label: "CC 2025",
    versionStr: "25.6",
    formatMajor: 0x0060,
    formatRev: 0x0009,
    appVersion: 0x0f8b0661,
  },
  2026: {
    year: 2026,
    label: "CC 2026",
    versionStr: "26.5",
    formatMajor: 0x0061,
    formatRev: 0x000b,
    appVersion: 0x0f928650,
  },
});

const FORMAT_MAJOR_TO_YEAR = Object.freeze({
  0x5e: 2023,
  0x5f: 2024,
  0x60: 2025,
  0x61: 2026,
  0x62: 2027,
});

const OPAQUE_LIST_TYPES = new Set(["btdk"]);
const MODEL_EXT_RE = /\.(?:glb|gltf|obj|fbx|usdz)(?=[\0\s"'<>\\\/]|$)/i;

const asciiDecoder = new TextDecoder("latin1");
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });
const asciiEncoder = new TextEncoder();

function readU16BE(u8, offset) {
  return ((u8[offset] << 8) | u8[offset + 1]) >>> 0;
}

function readU32BE(u8, offset) {
  return (
    ((u8[offset] << 24) |
      (u8[offset + 1] << 16) |
      (u8[offset + 2] << 8) |
      u8[offset + 3]) >>>
    0
  );
}

function writeU16BE(u8, offset, val) {
  u8[offset] = (val >>> 8) & 0xff;
  u8[offset + 1] = val & 0xff;
}

function writeU32BE(u8, offset, val) {
  u8[offset] = (val >>> 24) & 0xff;
  u8[offset + 1] = (val >>> 16) & 0xff;
  u8[offset + 2] = (val >>> 8) & 0xff;
  u8[offset + 3] = val & 0xff;
}

function tagAt(u8, offset) {
  return String.fromCharCode(
    u8[offset],
    u8[offset + 1],
    u8[offset + 2],
    u8[offset + 3]
  );
}

function inferYearFromFormatMajor(formatMajor) {
  if (FORMAT_MAJOR_TO_YEAR[formatMajor] !== undefined) {
    return FORMAT_MAJOR_TO_YEAR[formatMajor];
  }
  if (formatMajor > 0x62) {
    return 2027 + (formatMajor - 0x62);
  }
  return null;
}

/**
 * Decode packed 32-bit After Effects appVersion using U.dylib _U_AsciiVersion bitfields.
 * @param {number} v
 */
export function decodeAppVersion(v) {
  const u = v >>> 0;
  const major = ((u >>> 23) & 0x78) | ((u >>> 19) & 0x07);
  const minor = (u >>> 15) & 0x0f;
  const patch = (u >>> 11) & 0x0f;
  const stage = (u >>> 9) & 0x03;
  const build = (u & 0x1ff) | (((u >>> 30) & 0x01) << 9);
  return { major, minor, patch, stage, build };
}

export function formatDecodedVersion(decoded) {
  const base =
    decoded.patch > 0
      ? `${decoded.major}.${decoded.minor}.${decoded.patch}`
      : `${decoded.major}.${decoded.minor}`;
  return `v${base} (build ${decoded.build})`;
}

export function buildOutputFilename(originalName, targetYear = 2023) {
  const safeName = (originalName || "project.aep").trim() || "project.aep";
  const base = safeName.replace(/\.aep$/i, "");
  return `${base}_CC ${targetYear}(downgraded).aep`;
}

function scanChunkTree(u8, start, end, state) {
  let pos = start;
  while (pos < end) {
    if (pos + 8 > end) {
      throw new Error(`Truncated RIFX chunk header at 0x${pos.toString(16)}.`);
    }
    const tag = tagAt(u8, pos);
    const sz = readU32BE(u8, pos + 4);
    const payloadStart = pos + 8;
    const payloadEnd = payloadStart + sz;
    if (payloadEnd > end) {
      throw new Error(
        `RIFX chunk "${tag}" at 0x${pos.toString(16)} overflows container boundary.`
      );
    }
    state.chunkCount += 1;

    if (tag === "LIST") {
      if (sz < 4) {
        throw new Error(`Invalid LIST chunk size (${sz}) at 0x${pos.toString(16)}.`);
      }
      const listType = tagAt(u8, payloadStart);
      if (!OPAQUE_LIST_TYPES.has(listType)) {
        scanChunkTree(u8, payloadStart + 4, payloadEnd, state);
      }
    } else {
      if (tag === "ldta") state.ldtaSizes.add(sz);
      else if (tag === "cdta") state.cdtaSizes.add(sz);
      else if (tag === "tdui") state.hasTdui = true;
    }

    pos = payloadEnd + (sz % 2);
  }
  if (pos !== end) {
    throw new Error(`RIFX container alignment mismatch at 0x${pos.toString(16)}.`);
  }
}

/**
 * Inspect an uploaded .aep ArrayBuffer, verify its RIFX structure, decode versions,
 * and scan for cross-version compatibility warnings.
 * @param {ArrayBuffer} arrayBuffer
 */
export function inspectAep(arrayBuffer) {
  const u8 = new Uint8Array(arrayBuffer);
  const baseResult = {
    valid: false,
    convertible: false,
    alreadyTarget: false,
    error: null,
    byteLength: u8.byteLength,
    formatMajor: null,
    formatRev: null,
    appVersionRaw: null,
    decodedVersion: null,
    inferredYear: null,
    svapOffset: null,
    headOffset: null,
    rifxEnd: null,
    chunkCount: 0,
    warnings: [],
    availableTargets: [],
    defaultTargetYear: null,
  };

  if (u8.byteLength < 36) {
    return { ...baseResult, error: "File is too small to be a valid After Effects (.aep) project." };
  }

  // Detect XML (.aepx) project files
  const prefixText = utf8Decoder.decode(u8.subarray(0, Math.min(256, u8.byteLength))).trimStart();
  if (prefixText.startsWith("<?xml") || prefixText.startsWith("<AfterEffectsProject")) {
    return {
      ...baseResult,
      error: "XML project files (.aepx) are not supported. Please save as a binary .aep project.",
    };
  }

  if (tagAt(u8, 0) !== "RIFX" || tagAt(u8, 8) !== "Egg!") {
    return {
      ...baseResult,
      error: "Invalid file header. Expected a binary After Effects (.aep) RIFX/Egg! project.",
    };
  }

  const rifxSize = readU32BE(u8, 4);
  const rifxEnd = 8 + rifxSize;
  if (rifxEnd > u8.byteLength || rifxEnd < 12) {
    return {
      ...baseResult,
      error: "Corrupted project container: declared RIFX length does not match file size.",
    };
  }

  // Locate top-level svap (optional) and head (required) dynamically
  let pos = 12;
  let svapOffset = null;
  let headOffset = null;
  while (pos + 8 <= rifxEnd) {
    const tag = tagAt(u8, pos);
    const sz = readU32BE(u8, pos + 4);
    const payloadStart = pos + 8;
    const payloadEnd = payloadStart + sz;
    if (payloadEnd > rifxEnd) break;

    if (tag === "svap" && sz >= 4 && svapOffset === null) {
      svapOffset = payloadStart;
    } else if (tag === "head" && sz >= 20 && headOffset === null) {
      headOffset = payloadStart;
    }
    if (tag === "Fold" || (svapOffset !== null && headOffset !== null)) {
      if (headOffset !== null) break;
    }
    pos = payloadEnd + (sz % 2);
  }

  if (headOffset === null) {
    return {
      ...baseResult,
      error: "Missing project 'head' chunk. The .aep file may be incomplete or corrupted.",
    };
  }

  const state = {
    chunkCount: 0,
    ldtaSizes: new Set(),
    cdtaSizes: new Set(),
    hasTdui: false,
  };

  try {
    scanChunkTree(u8, 12, rifxEnd, state);
  } catch (err) {
    return {
      ...baseResult,
      error: err instanceof Error ? err.message : "Failed to parse RIFX chunk tree.",
    };
  }

  const formatMajor = readU16BE(u8, headOffset);
  const formatRev = readU16BE(u8, headOffset + 2);
  const appVersionRaw = readU32BE(u8, headOffset + 4);
  const decodedVersion = decodeAppVersion(appVersionRaw);
  const inferredYear = inferYearFromFormatMajor(formatMajor);

  // Determine available downgrade targets
  if (formatMajor < 0x5e) {
    return {
      ...baseResult,
      valid: true,
      convertible: false,
      alreadyTarget: true,
      formatMajor,
      formatRev,
      appVersionRaw,
      decodedVersion,
      inferredYear,
      svapOffset,
      headOffset,
      rifxEnd,
      chunkCount: state.chunkCount,
      warnings: ["This project is already older than After Effects CC 2023. No downgrade needed."],
    };
  }

  if (formatMajor === 0x5e) {
    return {
      ...baseResult,
      valid: true,
      convertible: false,
      alreadyTarget: true,
      formatMajor,
      formatRev,
      appVersionRaw,
      decodedVersion,
      inferredYear,
      svapOffset,
      headOffset,
      rifxEnd,
      chunkCount: state.chunkCount,
      warnings: ["This project is already saved for After Effects CC 2023."],
    };
  }

  // Verify structural chunk sizes for >= 0x5e (2023..2027)
  if (state.ldtaSizes.size > 0 && !state.ldtaSizes.has(164)) {
    const found = [...state.ldtaSizes].join(", ");
    return {
      ...baseResult,
      valid: true,
      convertible: false,
      formatMajor,
      formatRev,
      appVersionRaw,
      decodedVersion,
      inferredYear,
      svapOffset,
      headOffset,
      rifxEnd,
      chunkCount: state.chunkCount,
      error: `Unsupported layer data size (ldta=${found}B; expected 164B). Cannot safely downgrade with header patching.`,
    };
  }

  const availableTargets = Object.values(AE_TARGETS)
    .filter((t) => t.formatMajor < formatMajor)
    .sort((a, b) => a.year - b.year);

  const warnings = [];
  if (formatMajor > 0x62) {
    warnings.push(
      `Detected format 0x${formatMajor.toString(16)} (newer than AE 2027). Newer features may not load in older AE builds.`
    );
  }
  if (state.cdtaSizes.size > 0 && [...state.cdtaSizes].some((s) => s !== 204)) {
    warnings.push(
      `Non-standard composition data chunk size detected (cdta=${[...state.cdtaSizes].join(", ")}B).`
    );
  }

  // Scan RIFX body text for version-sensitive features
  const rifxText = asciiDecoder.decode(u8.subarray(12, rifxEnd));
  if (rifxText.includes("ADBE EP Text Document")) {
    warnings.push(
      "Uses Essential Properties Text Document (AE 2025+); targeting CC 2024 or CC 2023 may reset text overrides."
    );
  }
  const utf8Body = utf8Decoder.decode(u8.subarray(12, rifxEnd));
  if (MODEL_EXT_RE.test(utf8Body)) {
    warnings.push(
      "References 3D model assets (.glb/.gltf/.obj/.fbx/.usdz); native 3D models are not supported in CC 2023."
    );
  }
  if (state.hasTdui) {
    warnings.push(
      "Contains stream scripting IDs (tdui); recommended to open in AE 23.6+ rather than early 23.0 builds."
    );
  }

  return {
    ...baseResult,
    valid: true,
    convertible: availableTargets.length > 0,
    formatMajor,
    formatRev,
    appVersionRaw,
    decodedVersion,
    inferredYear,
    svapOffset,
    headOffset,
    rifxEnd,
    chunkCount: state.chunkCount,
    warnings,
    availableTargets,
    defaultTargetYear: availableTargets[0]?.year ?? null,
  };
}

/**
 * Patch Adobe After Effects year strings in the trailing XMP metadata packet only.
 * Preserves exact byte length and leaves internal LRdr render log paths untouched.
 */
function patchXmpTail(outBytes, rifxEnd, targetYear) {
  if (rifxEnd >= outBytes.length) return 0;
  const tail = outBytes.subarray(rifxEnd);
  const needlePrefix = asciiEncoder.encode("Adobe After Effects ");
  const yearBytes = asciiEncoder.encode(String(targetYear));
  let patched = 0;

  for (let i = 0; i <= tail.length - needlePrefix.length - 6; i++) {
    let match = true;
    for (let j = 0; j < needlePrefix.length; j++) {
      if (tail[i + j] !== needlePrefix[j]) {
        match = false;
        break;
      }
    }
    if (!match) continue;

    const yOff = i + needlePrefix.length;
    // Match "20XX ("
    if (
      tail[yOff] === 0x32 &&
      tail[yOff + 1] === 0x30 &&
      tail[yOff + 2] >= 0x30 &&
      tail[yOff + 2] <= 0x39 &&
      tail[yOff + 3] >= 0x30 &&
      tail[yOff + 3] <= 0x39 &&
      tail[yOff + 4] === 0x20 &&
      tail[yOff + 5] === 0x28
    ) {
      for (let k = 0; k < 4; k++) {
        tail[yOff + k] = yearBytes[k];
      }
      patched += 1;
    }
  }
  return patched;
}

/**
 * Downgrade a binary .aep ArrayBuffer to the requested target year (2023..2026)
 * and re-verify the resulting RIFX structure before returning.
 * @param {ArrayBuffer} arrayBuffer
 * @param {number} targetYear
 * @param {string} originalName
 */
export function downgradeAep(arrayBuffer, targetYear = 2023, originalName = "project.aep") {
  const sourceReport = inspectAep(arrayBuffer);
  if (!sourceReport.valid) {
    throw new Error(sourceReport.error || "Invalid .aep file.");
  }
  if (!sourceReport.convertible) {
    throw new Error(sourceReport.error || "This project cannot be downgraded further.");
  }

  const target = AE_TARGETS[targetYear];
  if (!target || target.formatMajor >= sourceReport.formatMajor) {
    throw new Error(`Target version CC ${targetYear} is not lower than the source project version.`);
  }

  const out = new Uint8Array(arrayBuffer.slice(0));

  if (sourceReport.svapOffset !== null) {
    writeU32BE(out, sourceReport.svapOffset, target.appVersion);
  }
  writeU16BE(out, sourceReport.headOffset, target.formatMajor);
  writeU16BE(out, sourceReport.headOffset + 2, target.formatRev);
  writeU32BE(out, sourceReport.headOffset + 4, target.appVersion);

  const xmpPatchedCount = patchXmpTail(out, sourceReport.rifxEnd, target.year);

  // Self-verify integrity of the output buffer
  if (out.byteLength !== arrayBuffer.byteLength) {
    throw new Error("Internal verification failed: output byte length changed.");
  }
  const verifiedReport = inspectAep(out.buffer);
  if (!verifiedReport.valid) {
    throw new Error(`Internal verification failed: ${verifiedReport.error}`);
  }
  if (
    verifiedReport.formatMajor !== target.formatMajor ||
    verifiedReport.formatRev !== target.formatRev ||
    verifiedReport.appVersionRaw !== target.appVersion ||
    verifiedReport.chunkCount !== sourceReport.chunkCount
  ) {
    throw new Error("Internal verification failed: header or chunk count mismatch.");
  }

  return {
    bytes: out,
    target,
    sourceReport,
    verifiedReport,
    xmpPatchedCount,
    filename: buildOutputFilename(originalName, target.year),
  };
}
