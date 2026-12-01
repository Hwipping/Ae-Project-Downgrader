import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  AE_TARGETS,
  buildOutputFilename,
  decodeAppVersion,
  downgradeAep,
  inspectAep,
} from "./aep-downgrader.js";

const UPLOADED_2027_AEP =
  "/Users/trueblue/.gemini/antigravity/brain/e7735ee6-4d29-4147-b677-a3878e08db77/.user_uploaded/media_1796048815481_6a7f7cad.aep";
const VERIFIED_2023_AEP =
  "/Users/trueblue/.gemini/antigravity/scratch/MONOGRAM_Logo_Animation_CC_2023.aep";

function toArrayBuffer(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function makeChunk(tag, payload) {
  const payloadBytes = typeof payload === "string" ? Buffer.from(payload, "latin1") : payload;
  const pad = payloadBytes.length % 2;
  const out = Buffer.alloc(8 + payloadBytes.length + pad);
  out.write(tag, 0, 4, "latin1");
  out.writeUInt32BE(payloadBytes.length, 4);
  payloadBytes.copy(out, 8);
  return out;
}

function makeSyntheticAep({
  formatMajor = 0x0062,
  formatRev = 6,
  appVersion = 0x0f98064e,
  includeSvap = true,
  extraChunks = [],
  tail = "",
} = {}) {
  const headPayload = Buffer.alloc(20);
  headPayload.writeUInt16BE(formatMajor, 0);
  headPayload.writeUInt16BE(formatRev, 2);
  headPayload.writeUInt32BE(appVersion >>> 0, 4);

  const chunks = [];
  if (includeSvap) {
    const svapPayload = Buffer.alloc(4);
    svapPayload.writeUInt32BE(appVersion >>> 0, 0);
    chunks.push(makeChunk("svap", svapPayload));
  }
  chunks.push(makeChunk("head", headPayload));
  for (const c of extraChunks) chunks.push(c);

  const inner = Buffer.concat(chunks);
  const rifxHeader = Buffer.alloc(12);
  rifxHeader.write("RIFX", 0, 4, "latin1");
  rifxHeader.writeUInt32BE(4 + inner.length, 4);
  rifxHeader.write("Egg!", 8, 4, "latin1");

  return toArrayBuffer(Buffer.concat([rifxHeader, inner, Buffer.from(tail, "utf8")]));
}

test("decodeAppVersion matches BEE_VersionRecord values", () => {
  assert.deepEqual(decodeAppVersion(0x0bbb0637), { major: 23, minor: 6, patch: 0, stage: 3, build: 55 });
  assert.deepEqual(decodeAppVersion(0x0f830641), { major: 24, minor: 6, patch: 0, stage: 3, build: 65 });
  assert.deepEqual(decodeAppVersion(0x0f8b0661), { major: 25, minor: 6, patch: 0, stage: 3, build: 97 });
  assert.deepEqual(decodeAppVersion(0x0f928650), { major: 26, minor: 5, patch: 0, stage: 3, build: 80 });
  assert.deepEqual(decodeAppVersion(0x0f98064e), { major: 27, minor: 0, patch: 0, stage: 3, build: 78 });
});

test("buildOutputFilename appends _CC <year>(downgraded).aep", () => {
  assert.equal(
    buildOutputFilename("MONOGRAM_Logo_Animation_CC_2027.aep", 2023),
    "MONOGRAM_Logo_Animation_CC_2027_CC 2023(downgraded).aep"
  );
  assert.equal(
    buildOutputFilename("My Comp.AEP", 2024),
    "My Comp_CC 2024(downgraded).aep"
  );
});

test("downgradeAep produces byte-for-byte identical output to verified CC 2023 file", () => {
  const inputBuf = fs.readFileSync(UPLOADED_2027_AEP);
  const expectedBuf = fs.readFileSync(VERIFIED_2023_AEP);

  const report = inspectAep(toArrayBuffer(inputBuf));
  assert.equal(report.valid, true);
  assert.equal(report.convertible, true);
  assert.equal(report.inferredYear, 2027);
  assert.equal(report.chunkCount, 5816);
  assert.equal(report.defaultTargetYear, 2023);

  const res = downgradeAep(toArrayBuffer(inputBuf), 2023, "MONOGRAM_Logo_Animation_CC_2027.aep");
  assert.equal(res.filename, "MONOGRAM_Logo_Animation_CC_2027_CC 2023(downgraded).aep");
  assert.equal(res.xmpPatchedCount, 4);
  assert.equal(Buffer.compare(Buffer.from(res.bytes), expectedBuf), 0);
});

test("downgradeAep supports 2027 -> 2026, 2025, 2024, 2023 and re-inspects cleanly", () => {
  const inputBuf = toArrayBuffer(fs.readFileSync(UPLOADED_2027_AEP));
  for (const year of [2026, 2025, 2024, 2023]) {
    const res = downgradeAep(inputBuf, year, "demo.aep");
    const reinspected = inspectAep(res.bytes.buffer);
    assert.equal(reinspected.valid, true);
    assert.equal(reinspected.inferredYear, year);
    assert.equal(reinspected.formatMajor, AE_TARGETS[year].formatMajor);
    assert.equal(reinspected.formatRev, AE_TARGETS[year].formatRev);
    assert.equal(reinspected.appVersionRaw, AE_TARGETS[year].appVersion);
    assert.equal(reinspected.chunkCount, 5816);
  }
});

test("edge cases: .aepx rejection, corrupt header, already CC 2023, missing svap, compatibility warnings", () => {
  const xmlRes = inspectAep(toArrayBuffer(Buffer.from('<?xml version="1.0"?><AfterEffectsProject/>')));
  assert.equal(xmlRes.valid, false);
  assert.match(xmlRes.error, /\.aepx/i);

  const badRes = inspectAep(toArrayBuffer(Buffer.from("NOT_A_RIFX_FILE_AT_ALL_1234567890123456")));
  assert.equal(badRes.valid, false);

  const ae23Res = inspectAep(
    makeSyntheticAep({ formatMajor: 0x005e, formatRev: 9, appVersion: 0x0bbb0637 })
  );
  assert.equal(ae23Res.valid, true);
  assert.equal(ae23Res.convertible, false);
  assert.equal(ae23Res.alreadyTarget, true);
  assert.equal(ae23Res.availableTargets.length, 0);

  // Missing svap chunk should still downgrade cleanly
  const noSvapBuf = makeSyntheticAep({
    includeSvap: false,
    extraChunks: [makeChunk("ldta", Buffer.alloc(164))],
    tail: "<xmp:CreatorTool>Adobe After Effects 2027 (Macintosh)</xmp:CreatorTool>",
  });
  const noSvapRes = downgradeAep(noSvapBuf, 2023, "nosvap.aep");
  assert.equal(noSvapRes.sourceReport.svapOffset, null);
  assert.equal(noSvapRes.verifiedReport.inferredYear, 2023);
  assert.equal(noSvapRes.xmpPatchedCount, 1);

  // Compatibility warnings for 3D models & EP Text Document & tdui
  const warnBuf = makeSyntheticAep({
    extraChunks: [
      makeChunk("Utf8", "ADBE EP Text Document"),
      makeChunk("Utf8", "models/hero.glb"),
      makeChunk("tdui", Buffer.alloc(4)),
    ],
  });
  const warnRes = inspectAep(warnBuf);
  assert.equal(warnRes.valid, true);
  assert.equal(warnRes.warnings.length, 3);
});
