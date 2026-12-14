import {
  AE_TARGETS,
  downgradeAep,
  formatDecodedVersion,
  inspectAep,
} from "./aep-downgrader.js";

const els = {
  step1: document.getElementById("step-1"),
  step2: document.getElementById("step-2"),
  step3: document.getElementById("step-3"),
  step1Status: document.getElementById("step-1-status"),
  step2Status: document.getElementById("step-2-status"),
  step3Status: document.getElementById("step-3-status"),

  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("file-input"),
  browseBtn: document.getElementById("browse-btn"),
  fileSummary: document.getElementById("file-summary"),
  fileName: document.getElementById("file-name"),
  fileSize: document.getElementById("file-size"),
  removeFileBtn: document.getElementById("remove-file-btn"),

  detectedVersion: document.getElementById("detected-version"),
  detectedFormat: document.getElementById("detected-format"),
  detectedChunks: document.getElementById("detected-chunks"),
  inspectBanner: document.getElementById("inspect-banner"),
  warningsList: document.getElementById("warnings-list"),

  targetTabs: Array.from(document.querySelectorAll(".seg-tab")),
  progressLabel: document.getElementById("progress-label"),
  progressPct: document.getElementById("progress-pct"),
  progressFill: document.getElementById("progress-fill"),
  progressTrack: document.querySelector(".progress-track"),
  convertBtn: document.getElementById("convert-btn"),

  downloadPlaceholder: document.getElementById("download-placeholder"),
  downloadReady: document.getElementById("download-ready"),
  outputFilename: document.getElementById("output-filename"),
  patchSummary: document.getElementById("patch-summary"),
  downloadBtn: document.getElementById("download-btn"),
  clearBtn: document.getElementById("clear-btn"),
  pageDropOverlay: document.getElementById("page-drop-overlay"),
};

const state = {
  file: null,
  buffer: null,
  report: null,
  targetYear: 2023,
  downloadUrl: null,
  downloadFilename: null,
};

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function revokeDownloadUrl() {
  if (state.downloadUrl) {
    URL.revokeObjectURL(state.downloadUrl);
    state.downloadUrl = null;
  }
}

function triggerDownload(url, filename) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function setProgress(pct, label) {
  els.progressFill.style.width = `${pct}%`;
  els.progressTrack.setAttribute("aria-valuenow", String(pct));
  els.progressPct.textContent = `${pct}%`;
  els.progressLabel.textContent = label;
}

function setStatusTag(el, text, bgClass) {
  el.textContent = text;
  el.className = `status-tag ${bgClass}`;
}

function updateTargetTabs(availableTargets, defaultYear) {
  const allowedYears = new Set(availableTargets.map((t) => t.year));
  state.targetYear = allowedYears.has(2023)
    ? 2023
    : defaultYear ?? 2023;

  for (const btn of els.targetTabs) {
    const yr = Number(btn.dataset.year);
    const enabled = allowedYears.has(yr);
    btn.disabled = !enabled;
    const selected = enabled && yr === state.targetYear;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-checked", selected ? "true" : "false");
  }

  els.convertBtn.textContent = `Convert to CC ${state.targetYear} →`;
}

function resetApp() {
  revokeDownloadUrl();
  state.file = null;
  state.buffer = null;
  state.report = null;
  state.targetYear = 2023;
  state.downloadFilename = null;

  els.fileInput.value = "";
  els.dropzone.hidden = false;
  els.fileSummary.hidden = true;
  els.inspectBanner.hidden = true;
  els.warningsList.hidden = true;
  els.warningsList.innerHTML = "";

  els.step1.className = "step-card is-active";
  setStatusTag(els.step1Status, "Waiting for file", "bg-yellow");

  els.step2.className = "step-card is-locked";
  setStatusTag(els.step2Status, "Locked", "bg-cream");
  els.convertBtn.disabled = true;
  updateTargetTabs(Object.values(AE_TARGETS), 2023);
  setProgress(0, "Ready to patch RIFX headers");

  els.step3.className = "step-card is-locked";
  setStatusTag(els.step3Status, "Pending", "bg-cream");
  els.downloadPlaceholder.hidden = false;
  els.downloadReady.hidden = true;
}

async function handleFile(file) {
  if (!file) return;
  revokeDownloadUrl();
  els.fileInput.value = "";
  state.downloadFilename = null;

  const buffer = await file.arrayBuffer();
  const report = inspectAep(buffer);

  state.file = file;
  state.buffer = buffer;
  state.report = report;

  els.dropzone.hidden = true;
  els.fileSummary.hidden = false;
  els.fileName.textContent = file.name;
  els.fileSize.textContent = formatBytes(file.size);

  if (report.valid) {
    const yearLabel = report.inferredYear ? `AE ${report.inferredYear}` : "Legacy AE";
    els.detectedVersion.textContent = `${yearLabel} · ${formatDecodedVersion(report.decodedVersion)}`;
    els.detectedFormat.textContent = `0x${report.formatMajor.toString(16).padStart(4, "0")} rev ${report.formatRev}`;
    els.detectedChunks.textContent = report.chunkCount.toLocaleString("en-US");
  } else {
    els.detectedVersion.textContent = "Unsupported";
    els.detectedFormat.textContent = "—";
    els.detectedChunks.textContent = "—";
  }

  // Warnings
  els.warningsList.innerHTML = "";
  if (report.warnings.length > 0) {
    for (const msg of report.warnings) {
      const li = document.createElement("li");
      li.textContent = msg;
      els.warningsList.appendChild(li);
    }
    els.warningsList.hidden = false;
  } else {
    els.warningsList.hidden = true;
  }

  // Status & step unlocking
  els.step3.className = "step-card is-locked";
  setStatusTag(els.step3Status, "Pending", "bg-cream");
  els.downloadPlaceholder.hidden = false;
  els.downloadReady.hidden = true;
  setProgress(0, "Ready to patch RIFX headers");

  if (!report.valid || report.error) {
    els.inspectBanner.textContent = report.error || "Invalid project file.";
    els.inspectBanner.className = "banner is-error";
    els.inspectBanner.hidden = false;

    els.step1.className = "step-card is-active";
    setStatusTag(els.step1Status, "Error", "bg-blush");
    els.step2.className = "step-card is-locked";
    setStatusTag(els.step2Status, "Blocked", "bg-cream");
    els.convertBtn.disabled = true;
    return;
  }

  if (report.alreadyTarget || !report.convertible) {
    els.inspectBanner.textContent = "No downgrade needed — this file already opens in CC 2023.";
    els.inspectBanner.className = "banner is-info";
    els.inspectBanner.hidden = false;

    els.step1.className = "step-card is-complete";
    setStatusTag(els.step1Status, "Already CC 2023+", "bg-yellow");
    els.step2.className = "step-card is-locked";
    setStatusTag(els.step2Status, "Not needed", "bg-cream");
    els.convertBtn.disabled = true;
    updateTargetTabs([], null);
    return;
  }

  els.inspectBanner.textContent = "Compatible — ready to downgrade without modifying project layers.";
  els.inspectBanner.className = "banner is-ok";
  els.inspectBanner.hidden = false;

  els.step1.className = "step-card is-complete";
  setStatusTag(els.step1Status, "Verified", "bg-mint");

  els.step2.className = "step-card is-active";
  setStatusTag(els.step2Status, "Ready", "bg-yellow");
  updateTargetTabs(report.availableTargets, report.defaultTargetYear);
  els.convertBtn.disabled = false;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runConvert() {
  if (!state.buffer || !state.report?.convertible) return;
  els.convertBtn.disabled = true;
  setStatusTag(els.step2Status, "Converting...", "bg-yellow");

  try {
    setProgress(30, "Parsing RIFX chunk tree...");
    await wait(110);

    setProgress(70, `Patching headers to CC ${state.targetYear}...`);
    const result = downgradeAep(state.buffer, state.targetYear, state.file.name);
    await wait(130);

    setProgress(100, `Verified ${result.verifiedReport.chunkCount.toLocaleString("en-US")} chunks!`);

    revokeDownloadUrl();
    const blob = new Blob([result.bytes], { type: "application/octet-stream" });
    state.downloadUrl = URL.createObjectURL(blob);
    state.downloadFilename = result.filename;

    // Update Step 2 & Step 3 UI (manual download on click)
    els.step2.className = "step-card is-complete";
    setStatusTag(els.step2Status, "Done", "bg-mint");

    els.step3.className = "step-card is-active";
    setStatusTag(els.step3Status, "Ready", "bg-mint");
    els.downloadPlaceholder.hidden = true;
    els.downloadReady.hidden = false;
    els.outputFilename.textContent = result.filename;

    const srcHex = `0x${result.sourceReport.formatMajor.toString(16).padStart(4, "0")}`;
    const dstHex = `0x${result.target.formatMajor.toString(16).padStart(4, "0")}`;
    els.patchSummary.textContent =
      `head ${srcHex} → ${dstHex} (rev ${result.target.formatRev}) · ` +
      `${result.sourceReport.svapOffset !== null ? "svap updated · " : ""}` +
      `${result.xmpPatchedCount} XMP tag(s) updated · ` +
      `${result.verifiedReport.chunkCount.toLocaleString("en-US")} chunks verified.`;
  } catch (err) {
    setProgress(0, "Conversion failed");
    setStatusTag(els.step2Status, "Error", "bg-blush");
    els.inspectBanner.textContent = err instanceof Error ? err.message : "Conversion failed.";
    els.inspectBanner.className = "banner is-error";
    els.inspectBanner.hidden = false;
  } finally {
    els.convertBtn.disabled = false;
  }
}

// Event Wiring
els.browseBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  els.fileInput.click();
});

els.dropzone.addEventListener("click", () => {
  els.fileInput.click();
});

els.dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    els.fileInput.click();
  }
});

function hasFiles(e) {
  return Array.from(e.dataTransfer?.types || []).includes("Files");
}

let dragDepth = 0;

function hideDropOverlay() {
  dragDepth = 0;
  els.pageDropOverlay.hidden = true;
  els.dropzone.classList.remove("is-dragover");
}

window.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth += 1;
  els.pageDropOverlay.hidden = false;
  els.dropzone.classList.add("is-dragover");
});

window.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});

window.addEventListener("dragleave", (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    hideDropOverlay();
  }
});

window.addEventListener("drop", (e) => {
  e.preventDefault();
  hideDropOverlay();
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    handleFile(file);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

window.addEventListener("blur", hideDropOverlay);

els.fileInput.addEventListener("change", () => {
  const file = els.fileInput.files?.[0];
  if (file) handleFile(file);
});

els.removeFileBtn.addEventListener("click", resetApp);
els.clearBtn.addEventListener("click", resetApp);

for (const btn of els.targetTabs) {
  btn.addEventListener("click", () => {
    if (btn.disabled) return;
    state.targetYear = Number(btn.dataset.year);
    for (const other of els.targetTabs) {
      const active = other === btn;
      other.classList.toggle("is-selected", active);
      other.setAttribute("aria-checked", active ? "true" : "false");
    }
    els.convertBtn.textContent = `Convert to CC ${state.targetYear} →`;
  });
}

els.convertBtn.addEventListener("click", runConvert);

els.downloadBtn.addEventListener("click", () => {
  if (state.downloadUrl && state.downloadFilename) {
    triggerDownload(state.downloadUrl, state.downloadFilename);
    setStatusTag(els.step3Status, "Downloaded", "bg-mint");
  }
});

window.addEventListener("beforeunload", revokeDownloadUrl);
