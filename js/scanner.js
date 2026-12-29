import {
  VIDEO_EXT_RE,
  SUBTITLE_EXT_RE,
  stripExtension,
  normalizeTitleForKey,
  parseMediaEntry,
  mergeMediaEntry,
  detectCodec,
  getSubtitleStemAndLang
} from "./media.js";
import { saveLibraryState, parseTextOrCsvList } from "./storage.js";
import { probeMediaFile } from "./media-probe.js";

export const SKIP_DIR_NAMES = new Set([
  ".git",
  ".thumbnails",
  "$recycle.bin",
  "system volume information"
]);

export function isSkippedRelativePath(relPath = "") {
  const parts = String(relPath || "").split("/").filter(Boolean);
  return parts.some((part, idx) => {
    const lower = part.toLowerCase();
    if (idx < parts.length - 1 && SKIP_DIR_NAMES.has(lower)) return true;
    return part.startsWith(".");
  });
}

export function recordSidecarSubtitle(sidecarsByDir, dirKey, fileName) {
  const { stem, lang } = getSubtitleStemAndLang(fileName);
  if (!stem) return;

  const normalizedDir = String(dirKey || "").replace(/\\/g, "/").toLowerCase();
  let dirMap = sidecarsByDir.get(normalizedDir);
  if (!dirMap) {
    dirMap = new Map();
    sidecarsByDir.set(normalizedDir, dirMap);
  }

  let langSet = dirMap.get(stem);
  if (!langSet) {
    langSet = new Set();
    dirMap.set(stem, langSet);
  }
  if (lang) langSet.add(lang);
}

export function attachSidecarSubtitles(entries, sidecarsByDir) {
  for (const { entry, relPath } of entries) {
    const norm = String(relPath || "").replace(/\\/g, "/").toLowerCase();
    const slashIdx = norm.lastIndexOf("/");
    const dir = slashIdx >= 0 ? norm.slice(0, slashIdx) : "";
    const base = slashIdx >= 0 ? norm.slice(slashIdx + 1) : norm;
    const stem = stripExtension(base).trim();

    const dirMap = sidecarsByDir.get(dir);
    if (!dirMap) continue;

    const matchedLangs = new Set();
    let matchedAny = false;

    for (const [subStem, langs] of dirMap.entries()) {
      if (subStem === stem || subStem.startsWith(`${stem}.`) || subStem.startsWith(`${stem}-`)) {
        matchedAny = true;
        for (const l of langs) matchedLangs.add(l);
      }
    }

    if (matchedAny) {
      entry.hasExternalSubtitles = true;
      entry.externalSubtitleLangs = Array.from(
        new Set([...(entry.externalSubtitleLangs || []), ...matchedLangs])
      );
    }
  }
}

export function createScanner({
  state,
  dom,
  makeId,
  render,
  setScanStatus,
  setScanningUi,
  setLibraryLoading
}) {
  let activeScanController = null;
  const loggedProbeFailures = new Set();

  function logProbeFailure(relPath, probe) {
    if (!probe?.probeFailed) return;
    const reason = probe.probeReason || "unknown reason";
    const key = `${probe.probeStatus || "failed"}:${relPath}:${reason}`;
    if (loggedProbeFailures.has(key)) return;
    loggedProbeFailures.add(key);
    console.warn(`[probe:${probe.probeStatus || "failed"}] ${relPath} — ${reason}`);
  }

  function cancelActiveScan() {
    if (activeScanController && !activeScanController.signal.aborted) {
      activeScanController.abort();
    }
  }

  async function walkDirectoryHandle(
    dirHandle,
    prefix = "",
    stats = { scanned: 0, added: 0, merged: 0, lastUiAt: 0 },
    signal = null,
    sidecarsByDir = new Map()
  ) {
    const pendingVideos = [];
    const subDirs = [];

    for await (const [name, handle] of dirHandle.entries()) {
      if (signal?.aborted) return stats;
      if (!name || name.startsWith(".")) continue;
      const lowerName = name.toLowerCase();
      const relPath = prefix ? `${prefix}/${name}` : name;

      if (handle.kind === "file") {
        if (SUBTITLE_EXT_RE.test(lowerName)) {
          recordSidecarSubtitle(sidecarsByDir, prefix, name);
          continue;
        }

        if (VIDEO_EXT_RE.test(lowerName)) {
          const entry = parseMediaEntry(name, relPath, 0, makeId());

          try {
            const fileData = await handle.getFile();
            if (signal?.aborted) return stats;

            entry.sizeBytes = Number(fileData.size) > 0 ? Number(fileData.size) : 0;
            const probe = await probeMediaFile(fileData);
            logProbeFailure(relPath, probe);

            if (probe.resolution) entry.resolution = probe.resolution;
            entry.codec = probe.codec || detectCodec(name, relPath);
            entry.probeFailed = probe.probeFailed;
            entry.probeStatus = probe.probeStatus;
            entry.probeReason = probe.probeReason;
            entry.durationSec = probe.durationSec ?? entry.durationSec ?? null;
            entry.audio = probe.audio || entry.audio || "";
            entry.audioTrackCount = probe.audioTrackCount ?? entry.audioTrackCount ?? null;
            entry.audioLanguages =
              Array.isArray(probe.audioLanguages) && probe.audioLanguages.length
                ? Array.from(new Set([...(entry.audioLanguages || []), ...probe.audioLanguages]))
                : entry.audioLanguages || [];
            entry.hasSubtitles = Boolean(probe.hasSubtitles || entry.hasSubtitles);
          } catch (err) {
            if (signal?.aborted) return stats;
            console.warn(`Skipped unreadable file during scan (${relPath}):`, err);
            entry.probeFailed = true;
            entry.probeStatus = "unprobed";
            entry.probeReason = err?.name || "getfile-error";
          }

          pendingVideos.push({ entry, relPath });
        }
      } else if (handle.kind === "directory") {
        if (SKIP_DIR_NAMES.has(lowerName)) continue;
        subDirs.push({ name, handle, relPath });
      }
    }

    for (const sub of subDirs) {
      if (signal?.aborted) return stats;
      await walkDirectoryHandle(sub.handle, sub.relPath, stats, signal, sidecarsByDir);
    }

    attachSidecarSubtitles(pendingVideos, sidecarsByDir);

    for (const { entry, relPath } of pendingVideos) {
      const key = normalizeTitleForKey(entry.title);
      const existed =
        entry.type === "tv" &&
        entry.status === "owned" &&
        state.items.some(
          (it) =>
            it.status === "owned" &&
            it.type === "tv" &&
            normalizeTitleForKey(it.title) === key
        );

      mergeMediaEntry(state.items, entry);
      stats.scanned += 1;
      if (existed) stats.merged += 1;
      else stats.added += 1;

      const now = performance.now();
      if (stats.scanned === 1 || stats.scanned % 25 === 0 || now - stats.lastUiAt > 120) {
        stats.lastUiAt = now;
        setScanStatus(
          `Scanning: ${stats.scanned} videos (${stats.added} new, ${stats.merged} merged) — ${relPath}`,
          "active"
        );
      }
    }

    return stats;
  }

  async function processFileList(files, { reportProgress = false, signal = null } = {}) {
    let sawWishlist = false;
    let sawOwned = false;
    let sawCsvOrTxt = false;
    let scannedVideos = 0;
    let addedCount = 0;
    let mergedCount = 0;
    let skippedCount = 0;
    let lastUiAt = 0;
    let showedImportLoading = false;
    const stats = { scanned: 0, added: 0, merged: 0, skipped: 0, canceled: false };

    const sidecarsByDir = new Map();
    const pendingVideos = [];

    for (const file of files) {
      if (signal?.aborted) {
        stats.canceled = true;
        break;
      }
      const rel = file.webkitRelativePath || file.name;
      if (isSkippedRelativePath(rel)) continue;
      if (SUBTITLE_EXT_RE.test(file.name)) {
        const norm = String(rel).replace(/\\/g, "/");
        const slashIdx = norm.lastIndexOf("/");
        const dirKey = slashIdx >= 0 ? norm.slice(0, slashIdx) : "";
        const baseName = slashIdx >= 0 ? norm.slice(slashIdx + 1) : norm;
        recordSidecarSubtitle(sidecarsByDir, dirKey, baseName);
      }
    }

    const hasListFile = !reportProgress && files.some((f) => /\.(?:txt|csv)$/i.test(f.name));
    if (hasListFile && !stats.canceled) {
      setLibraryLoading(true, "Importing lists…");
      showedImportLoading = true;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }

    try {
      for (let i = 0; i < files.length; i++) {
        if (signal?.aborted) {
          stats.canceled = true;
          break;
        }

        const file = files[i];
        const rel = file.webkitRelativePath || file.name;
        if (isSkippedRelativePath(rel)) continue;

        const lower = file.name.toLowerCase();
        if (lower.endsWith(".txt") || lower.endsWith(".csv")) {
          const text = await file.text();
          if (signal?.aborted) {
            stats.canceled = true;
            break;
          }
          const result = parseTextOrCsvList(text, state.items, makeId);
          state.items = result.items;
          const s = result.stats || { added: 0, merged: 0, skipped: 0 };
          addedCount += s.added;
          mergedCount += s.merged;
          skippedCount += s.skipped;
          sawCsvOrTxt = true;
          if (result.hasWishlist) sawWishlist = true;
          if (result.hasOwned) sawOwned = true;
        } else if (VIDEO_EXT_RE.test(lower) || file.type.startsWith("video/")) {
          const parsed = parseMediaEntry(file.name, rel, file.size, makeId());
          const probe = await probeMediaFile(file);
          logProbeFailure(rel, probe);

          if (probe.resolution) parsed.resolution = probe.resolution;
          parsed.codec = probe.codec || detectCodec(file.name, rel);
          parsed.probeFailed = probe.probeFailed;
          parsed.probeStatus = probe.probeStatus;
          parsed.probeReason = probe.probeReason;
          parsed.audio = probe.audio || parsed.audio || "";
          parsed.audioTrackCount = probe.audioTrackCount ?? parsed.audioTrackCount ?? null;
          parsed.audioLanguages =
            Array.isArray(probe.audioLanguages) && probe.audioLanguages.length
              ? Array.from(new Set([...(parsed.audioLanguages || []), ...probe.audioLanguages]))
              : parsed.audioLanguages || [];
          parsed.hasSubtitles = Boolean(probe.hasSubtitles || parsed.hasSubtitles);
          parsed.durationSec = probe.durationSec ?? parsed.durationSec ?? null;

          pendingVideos.push({ entry: parsed, relPath: rel });
        }

        const now = performance.now();
        if (
          reportProgress &&
          (i === 0 || i % 25 === 0 || i === files.length - 1 || now - lastUiAt > 120)
        ) {
          lastUiAt = now;
          setScanStatus(
            `Scanning folder: ${i + 1}/${files.length} files (${pendingVideos.length} videos, ${addedCount} new)`,
            "active"
          );
        }
      }

      if (!stats.canceled && pendingVideos.length > 0) {
        attachSidecarSubtitles(pendingVideos, sidecarsByDir);
        for (const { entry } of pendingVideos) {
          const key = normalizeTitleForKey(entry.title);
          const existed =
            entry.type === "tv" &&
            entry.status === "owned" &&
            state.items.some(
              (it) =>
                it.status === "owned" &&
                it.type === "tv" &&
                normalizeTitleForKey(it.title) === key
            );

          mergeMediaEntry(state.items, entry);
          sawOwned = true;
          scannedVideos += 1;
          if (existed) mergedCount += 1;
          else addedCount += 1;
        }
      }

      if (sawWishlist && !sawOwned) {
        state.activeTab = "wishlist";
      } else if (sawOwned) {
        state.activeTab = "owned";
      }

      saveLibraryState(state.items, state.settings);
      render();
    } finally {
      if (showedImportLoading && !dom.libraryContainer?.querySelector(".media-card, .empty-state")) {
        render();
      }
    }

    stats.scanned = scannedVideos;
    stats.added = addedCount;
    stats.merged = mergedCount;
    stats.skipped = skippedCount;

    if (sawCsvOrTxt && !reportProgress) {
      setScanStatus(
        `Import summary: ${addedCount} added, ${mergedCount} merged into existing TV, ${skippedCount} skipped/unchanged.`,
        stats.canceled ? "active" : "done",
        7000
      );
    } else if (reportProgress) {
      if (stats.canceled) {
        setScanStatus(
          `Scan canceled: ${scannedVideos} videos processed, ${addedCount} added, ${mergedCount} merged (partial results saved).`,
          "active",
          6000
        );
      } else {
        setScanStatus(
          `Scan complete: ${scannedVideos} videos checked, ${addedCount} added, ${mergedCount} merged into existing TV series.`,
          "done",
          6000
        );
      }
    }

    return stats;
  }

  async function handleScanFolder() {
    if (activeScanController) return;

    loggedProbeFailures.clear();
    const controller = new AbortController();
    activeScanController = controller;
    const { signal } = controller;
    const stats = { scanned: 0, added: 0, merged: 0, lastUiAt: 0 };

    setScanningUi(true);

    try {
      let dirHandle = null;

      if (typeof window.showDirectoryPicker === "function") {
        try {
          dirHandle = await window.showDirectoryPicker({ mode: "read" });
        } catch (err) {
          if (err && err.name === "AbortError") {
            setScanStatus("Folder scan canceled.", "active", 2500);
            return;
          }
          console.warn("Directory picker failed, falling back to folder input:", err);
        }
      }

      if (dirHandle) {
        try {
          setScanStatus(`Scanning "${dirHandle.name}"...`, "active");
          await walkDirectoryHandle(dirHandle, dirHandle.name, stats, signal);

          state.activeTab = "owned";
          saveLibraryState(state.items, state.settings);
          render();

          if (signal.aborted) {
            setScanStatus(
              `Scan canceled: ${stats.scanned} videos found, ${stats.added} added, ${stats.merged} merged (partial results saved).`,
              "active",
              6000
            );
          } else {
            setScanStatus(
              `Scan complete: ${stats.scanned} videos found, ${stats.added} added, ${stats.merged} merged into existing TV series.`,
              "done",
              6000
            );
          }
        } catch (err) {
          if (signal.aborted || (err && err.name === "AbortError")) {
            setScanStatus("Folder scan canceled.", "active", 2500);
            return;
          }
          console.error("Directory walk failed:", err);
          state.activeTab = "owned";
          saveLibraryState(state.items, state.settings);
          render();
          setScanStatus(
            `Scan stopped with error (${err?.name || "walk-error"}). Partial results saved.`,
            "error",
            7000
          );
        }
        return;
      }

      const fallbackInput = document.createElement("input");
      fallbackInput.type = "file";
      fallbackInput.webkitdirectory = true;
      fallbackInput.multiple = true;

      let settled = false;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        fallbackInput.removeEventListener("change", onChange);
        fallbackInput.removeEventListener("cancel", onCancel);
        fallbackInput.remove();
        if (activeScanController === controller) {
          activeScanController = null;
        }
        setScanningUi(false);
      };

      const onCancel = () => {
        setScanStatus("Folder scan canceled.", "active", 2500);
        cleanup();
      };

      const onChange = async () => {
        try {
          if (fallbackInput.files && fallbackInput.files.length > 0) {
            setScanStatus(`Scanning ${fallbackInput.files.length} selected files...`, "active");
            await processFileList(Array.from(fallbackInput.files), {
              reportProgress: true,
              signal
            });
          } else {
            setScanStatus("Folder scan canceled.", "active", 2500);
          }
        } catch (err) {
          console.error("Fallback folder scan failed:", err);
          setScanStatus("Folder scan encountered an error. Check console for details.", "error", 7000);
        } finally {
          cleanup();
        }
      };

      fallbackInput.addEventListener("change", onChange, { once: true });
      fallbackInput.addEventListener("cancel", onCancel, { once: true });
      fallbackInput.click();
      return;
    } catch (err) {
      console.error("Folder scan failed:", err);
      setScanStatus("Folder scan encountered an error. Check console for details.", "error", 7000);
    } finally {
      if (activeScanController === controller) {
        activeScanController = null;
      }
      setScanningUi(false);
    }
  }

  return {
    walkDirectoryHandle,
    processFileList,
    handleScanFolder,
    cancelActiveScan
  };
}