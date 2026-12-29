// UI/event coordinator
import {
  stripExtension,
  normalizeTitleForKey,
  parseSeasonInput,
  formatSeasonRange,
  parseMediaEntry,
  mergeMediaEntry,
  detectResolution,
  formatFileSize,
  parseSizeInput,
  normalizePathKey,
  mergeFileSizeMaps,
  findWishlistMatches,
  detectCodec, 
} from "./media.js";

import {
  DEFAULT_SETTINGS,
  loadLibraryState,
  saveLibraryState,
  updateBackupBadge,
  exportLibraryCsv,
  parseTextOrCsvList
} from "./storage.js";

import { createScanner } from "./scanner.js";
import { createLibraryView } from "./library-view.js";

let state = {
  items: [],
  activeTab: "owned", // "owned" | "wishlist"
  typeFilter: "all",  // "all" | "movie" | "tv"
  detailsFilter: "all", // "all" | "complete" | "missing"
  codecFilter: "all", // "all" | "HEVC" | "AV1" | "x264"
  searchQuery: "",
  onlyNeedsRename: false,
  onlyDuplicates: false,
  onlyGaps: false,
  onlyUpgrades: false,
  onlyProbeFailed: false,
  lastDeleted: null,
  settings: { ...DEFAULT_SETTINGS },
  probeStatusFilter: "all"
};

const dom = {};
let scanner = null;
let libraryView = null;

function cacheDom() {
  const ids = [
    "openAddBtn",
    "openSettingsBtn",
    "tabOwned",
    "tabWishlist",
    "ownedCount",
    "wishlistCount",
    "searchInput",
    "scanFolderBtn",
    "fileInput",
    "filterNeedsRename",
    "filterDuplicates",
    "filterGaps",
    "filterDetailsState",
    "filterCodec",
    "libraryStorageSummary",
    "filterUpgrades",
    "filterProbeFailed",
    "filterProbeStatus",
    "undoDeleteBtn",
    "libraryContainer",
    "azBar",
    "editModal",
    "editModalTitle",
    "closeEditModal",
    "cancelEditBtn",
    "editForm",
    "editId",
    "editStatus",
    "editType",
    "editTitle",
    "editYear",
    "tvFields",
    "editSeasons",
    "editEpisodes",
    "editPath",
    "settingsModal",
    "closeSettingsModal",
    "saveSettingsBtn",
    "helpModal",
    "closeHelpModal",
    "doneHelpBtn",
    "settingShowDelete",
    "settingSimpleView",
    "settingGroupTv",
    "settingStripExt",
    "resetViewPrefsBtn",
    "backupStatusBadge",
    "downloadCsvBtn",
    "typeFilterBar",
    "appVersionLabel",
    "clearListBtn",
    "editResolution",
    "editSize",
    "scanStatusBar",
    "scanStatusText",
    "dismissScanStatusBtn",
    "cancelScanBtn",
    "duplicateWarning",
    "openFiltersBtn",
    "filterBadge",
    "filterModal",
    "closeFiltersModal",
    "resetFiltersModalBtn",
    "applyFiltersBtn",
    "openHelpBtn",
    "swUpdateToast",
    "reloadSwBtn",
    "dismissSwToastBtn",
    "editCodec",
    "editAudio"
  ];

  for (const id of ids) {
    dom[id] = document.getElementById(id);
  }
}

function makeId() {
  return "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function markFixed(itemId) {
  const target = state.items.find((it) => it.id === itemId);
  if (!target) return;

  const key = normalizeTitleForKey(target.title);
  const matching = state.items.filter(
    (it) => it.status === target.status && normalizeTitleForKey(it.title) === key
  );

  const allSeasons = new Set(target.seasons || []);
  let totalEpisodes = 0;

  for (const m of matching) {
    for (const s of m.seasons || []) allSeasons.add(s);
    totalEpisodes += Number(m.episodes) > 0 ? Number(m.episodes) : 1;
  }

  target.type = "tv";
  target.needsRename = false;
  target.seasons = Array.from(allSeasons).sort((a, b) => a - b);
  target.episodes = Math.max(1, totalEpisodes);

  const removeIds = new Set(matching.filter((m) => m.id !== target.id).map((m) => m.id));
  if (removeIds.size > 0) {
    state.items = state.items.filter((it) => !removeIds.has(it.id));
  }

  saveLibraryState(state.items, state.settings);
  render();
}

function moveWishlistToOwned(itemId) {
  const item = state.items.find((it) => it.id === itemId);
  if (!item) return;

  item.status = "owned";
  if (item.type === "tv") {
    const normKey = normalizeTitleForKey(item.title);
    const duplicateOther = state.items.find(
      (other) =>
        other.id !== item.id &&
        other.status === "owned" &&
        other.type === "tv" &&
        normalizeTitleForKey(other.title) === normKey
    );
    if (duplicateOther) {
      const mergedSeasons = new Set([...(duplicateOther.seasons || []), ...(item.seasons || [])]);
      duplicateOther.seasons = Array.from(mergedSeasons).sort((a, b) => a - b);
      duplicateOther.episodes = (Number(duplicateOther.episodes) || 0) + (Number(item.episodes) || 0);
      state.items = state.items.filter((it) => it.id !== item.id);
    }
  }

  saveLibraryState(state.items, state.settings);
  render();
}

function addMissingSeasonsToWishlist(item, missingSeasons) {
  if (!item || !Array.isArray(missingSeasons) || missingSeasons.length === 0) return;

  const normKey = normalizeTitleForKey(item.title);
  const existingWishlistTv = state.items.find(
    (it) =>
      it.status === "wishlist" &&
      it.type === "tv" &&
      normalizeTitleForKey(it.title) === normKey
  );

  if (existingWishlistTv) {
    const mergedSeasons = new Set([
      ...(existingWishlistTv.seasons || []),
      ...missingSeasons
    ]);
    existingWishlistTv.seasons = Array.from(mergedSeasons).sort((a, b) => a - b);
    if (!existingWishlistTv.year && item.year) {
      existingWishlistTv.year = item.year;
    }
  } else {
    state.items.push({
      id: makeId(),
      status: "wishlist",
      type: "tv",
      title: item.title,
      year: item.year || "",
      seasons: [...missingSeasons].sort((a, b) => a - b),
      episodes: 0,
      path: "",
      resolution: "",
      sizeBytes: 0,
      needsRename: false
    });
  }

  saveLibraryState(state.items, state.settings);
  render();
}

function deleteItem(itemId) {
  const idx = state.items.findIndex((it) => it.id === itemId);
  if (idx === -1) return;
  const [removed] = state.items.splice(idx, 1);
  state.lastDeleted = { item: removed, index: idx };
  saveLibraryState(state.items, state.settings);
  render();
}

function undoDelete() {
  if (!state.lastDeleted) return;
  const { item, index } = state.lastDeleted;
  const insertAt = Math.min(Math.max(0, index), state.items.length);
  state.items.splice(insertAt, 0, item);
  state.lastDeleted = null;
  saveLibraryState(state.items, state.settings);
  render();
}

function renderAzBar() {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  dom.azBar.innerHTML = "";
  for (const letter of letters) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "az-btn";
    btn.textContent = letter;
    btn.addEventListener("click", () => {
      const anchor = document.getElementById(`letter-${letter}`);
      if (anchor) {
        anchor.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
    dom.azBar.appendChild(btn);
  }
}

function toggleTvFields() {
  const isTv = dom.editType.value === "tv";
  dom.tvFields.classList.toggle("hidden", !isTv);
}

function openEditModal(existingItem = null) {
  if (existingItem) {
    // edit mode
    dom.editModalTitle.textContent = "Edit Entry";
    dom.editId.value = existingItem.id;
    dom.editStatus.value = existingItem.status || state.activeTab;
    dom.editType.value = existingItem.type || "movie";
    dom.editTitle.value = existingItem.title || "";
    dom.editYear.value = existingItem.year || "";
    dom.editSeasons.value = formatSeasonRange(existingItem.seasons || []);
    dom.editEpisodes.value = existingItem.episodes ? String(existingItem.episodes) : "";
    dom.editResolution.value = existingItem.resolution || "";
    dom.editSize.value = formatFileSize(existingItem.sizeBytes) || "";
    dom.editPath.value = existingItem.path || "";
    dom.editCodec.value = existingItem.codec || detectCodec(existingItem.title, existingItem.path) || "";
    dom.editAudio.value = existingItem.audio || "";
  } else {
    // add mode
    dom.editModalTitle.textContent =
      state.activeTab === "wishlist" ? "Add to Wishlist" : "Add to Owned Library";
    dom.editId.value = "";
    dom.editStatus.value = state.activeTab;
    dom.editType.value = "movie";
    dom.editTitle.value = "";
    dom.editYear.value = "";
    dom.editSeasons.value = "";
    dom.editEpisodes.value = "";
    dom.editResolution.value = "";
    dom.editSize.value = "";
    dom.editPath.value = "";
    dom.editCodec.value = "";
    dom.editAudio.value = "";
  }

  toggleTvFields();
  updateEditDuplicateWarning();
  dom.editModal.classList.remove("hidden");
  dom.editTitle.focus();
}

function closeEditModal() {
  dom.editModal.classList.add("hidden");
}

function handleEditSubmit(e) {
  e.preventDefault();
  const title = dom.editTitle.value.trim();
  if (!title) return;

  const id = dom.editId.value;
  const status = dom.editStatus.value === "wishlist" ? "wishlist" : "owned";
  const type = dom.editType.value === "tv" ? "tv" : "movie";
  const year = dom.editYear.value.trim();
  const seasons = type === "tv" ? parseSeasonInput(dom.editSeasons.value) : [];
  const episodes = type === "tv" ? Math.max(0, Number(dom.editEpisodes.value) || 0) : 0;
  const path = dom.editPath.value.trim();

  const resolution = dom.editResolution.value || detectResolution(title, path);
  const sizeBytes = parseSizeInput(dom.editSize.value);
  const codec = dom.editCodec?.value || detectCodec(title, path);
  const audio = dom.editAudio?.value.trim() || "";

  if (id) {
    const item = state.items.find((it) => it.id === id);
    if (item) {
      item.status = status;
      item.type = type;
      item.title = title;
      item.year = year;
      item.seasons = seasons;
      item.episodes = episodes;
      item.resolution = resolution;
      item.sizeBytes = sizeBytes;
      item.path = path;
      item.codec = codec;
      item.audio = audio;
      item.audios = audio ? [audio] : [];
      // item.hasSubtitles is intentionally left untouched so editing doesn't wipe probed subtitle flags
      
      const currentPaths = Array.isArray(item.paths) ? item.paths : [];
      if (currentPaths.length <= 1) {
        item.paths = path ? [path] : [];
      }
    }
  } else {
    mergeMediaEntry(state.items, {
      id: makeId(),
      status,
      type,
      title,
      year,
      seasons,
      episodes,
      resolution,
      sizeBytes,
      path,
      codec,
      audio,
      audios: audio ? [audio] : [],
      hasSubtitles: false,
      needsRename: false
    });
  }

  state.activeTab = status;
  saveLibraryState(state.items, state.settings);
  closeEditModal();
  render();
}

function openSettingsModal() {
  dom.settingShowDelete.checked = Boolean(state.settings.showDelete);
  dom.settingSimpleView.checked = Boolean(state.settings.simpleView);
  dom.settingGroupTv.checked = Boolean(state.settings.groupTv);
  dom.settingStripExt.checked = Boolean(state.settings.stripExt);
  if (dom.appVersionLabel && !dom.appVersionLabel.textContent.trim()) {
    dom.appVersionLabel.textContent = "Version ...";
  }
  updateBackupBadge(dom.backupStatusBadge, state.items.length);
  loadAppVersion();
  renderLibraryStorageSummary();
  
  dom.settingsModal.classList.remove("hidden");
}

function closeSettingsModal() {
  dom.settingsModal.classList.add("hidden");
}

function saveSettingsModal() {
  state.settings = {
    showDelete: Boolean(dom.settingShowDelete.checked),
    simpleView: Boolean(dom.settingSimpleView.checked),
    groupTv: Boolean(dom.settingGroupTv.checked),
    stripExt: Boolean(dom.settingStripExt.checked)
  };
  saveLibraryState(state.items, state.settings);
  closeSettingsModal();
  render();
}

let scanStatusTimer = null;

function setScanStatus(message, mode = "active", autoHideMs = 0) {
  if (!dom.scanStatusBar || !dom.scanStatusText) return;
  if (scanStatusTimer) {
    clearTimeout(scanStatusTimer);
    scanStatusTimer = null;
  }

  dom.scanStatusText.textContent = message;
  dom.scanStatusBar.classList.remove("hidden", "is-done", "is-error");
  if (mode === "done") dom.scanStatusBar.classList.add("is-done");
  if (mode === "error") dom.scanStatusBar.classList.add("is-error");

  syncLayoutOffsets();

  if (autoHideMs > 0) {
    scanStatusTimer = setTimeout(() => {
      dom.scanStatusBar.classList.add("hidden");
      syncLayoutOffsets();
    }, autoHideMs);
  }
}

function setScanningUi(isScanning) {
  if (dom.scanFolderBtn) {
    dom.scanFolderBtn.disabled = isScanning;
    dom.scanFolderBtn.textContent = isScanning ? "Scanning..." : "Scan Folder";
  }
  if (dom.cancelScanBtn) {
    dom.cancelScanBtn.classList.toggle("hidden", !isScanning);
  }
}

function bindEvents() {
  dom.openAddBtn.addEventListener("click", () => openEditModal(null));
  dom.openHelpBtn?.addEventListener("click", openHelpModal);
  dom.openSettingsBtn.addEventListener("click", openSettingsModal);

  dom.tabOwned.addEventListener("click", () => {
    state.activeTab = "owned";
    render();
  });

  dom.tabWishlist.addEventListener("click", () => {
    state.activeTab = "wishlist";
    render();
  });

  dom.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value || "";
    render();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;

    if (dom.helpModal && !dom.helpModal.classList.contains("hidden")) {
      e.preventDefault();
      closeHelpModal();
      return;
    }
    if (dom.filterModal && !dom.filterModal.classList.contains("hidden")) {
      e.preventDefault();
      closeFiltersModal();
      return;
    }
    if (dom.settingsModal && !dom.settingsModal.classList.contains("hidden")) {
      e.preventDefault();
      closeSettingsModal();
      return;
    }
    if (dom.editModal && !dom.editModal.classList.contains("hidden")) {
      e.preventDefault();
      closeEditModal();
      return;
    }

    if (document.activeElement === dom.searchInput && (dom.searchInput.value || state.searchQuery)) {
      e.preventDefault();
      dom.searchInput.value = "";
      state.searchQuery = "";
      render();
    }
  });
  
  dom.filterNeedsRename.addEventListener("change", (e) => {
    state.onlyNeedsRename = Boolean(e.target.checked);
    render();
  });

  dom.filterDuplicates.addEventListener("change", (e) => {
    state.onlyDuplicates = Boolean(e.target.checked);
    render();
  });

  if (dom.filterGaps) {
    dom.filterGaps.addEventListener("change", (e) => {
      state.onlyGaps = Boolean(e.target.checked);
      render();
    });
  }

  if (dom.filterUpgrades) {
    dom.filterUpgrades.addEventListener("change", (e) => {
      state.onlyUpgrades = Boolean(e.target.checked);
      render();
    });
  }

  if (dom.filterDetailsState) {
    dom.filterDetailsState.addEventListener("change", (e) => {
      state.detailsFilter = e.target.value || "all";
      render();
    });
  }
  
  if (dom.filterProbeFailed) {
    dom.filterProbeFailed.addEventListener("change", (e) => {
      state.onlyProbeFailed = Boolean(e.target.checked);
      render();
    });
  }

  if (dom.filterCodec) {
    dom.filterCodec.addEventListener("change", (e) => {
      state.codecFilter = e.target.value || "all";
      render();
    });
  }
  
  if (dom.dismissScanStatusBtn) {
    dom.dismissScanStatusBtn.addEventListener("click", () => {
      if (scanStatusTimer) {
        clearTimeout(scanStatusTimer);
        scanStatusTimer = null;
      }
      dom.scanStatusBar?.classList.add("hidden");
      syncLayoutOffsets();
    });
  }

  if (dom.cancelScanBtn) {
    dom.cancelScanBtn.addEventListener("click", scanner.cancelActiveScan);
  }
  
  dom.undoDeleteBtn.addEventListener("click", undoDelete);
  
  dom.scanFolderBtn.addEventListener("click", () => {
    void scanner?.handleScanFolder();
  });

  dom.fileInput.addEventListener("change", async (e) => {
    if (e.target.files && e.target.files.length > 0) {
      await scanner.processFileList(Array.from(e.target.files))
      e.target.value = "";
    }
  });

  dom.closeEditModal.addEventListener("click", closeEditModal);
  dom.cancelEditBtn.addEventListener("click", closeEditModal);
  dom.editType.addEventListener("change", toggleTvFields);
  dom.editForm.addEventListener("submit", handleEditSubmit);

  dom.closeSettingsModal.addEventListener("click", closeSettingsModal);
  dom.resetViewPrefsBtn?.addEventListener("click", resetViewPreferences);
  dom.saveSettingsBtn.addEventListener("click", saveSettingsModal);

  dom.editModal.addEventListener("click", (e) => {
    if (e.target === dom.editModal) closeEditModal();
  });
  dom.settingsModal.addEventListener("click", (e) => {
    if (e.target === dom.settingsModal) closeSettingsModal();
  });

  dom.closeHelpModal?.addEventListener("click", closeHelpModal);
  dom.doneHelpBtn?.addEventListener("click", closeHelpModal);
  dom.helpModal?.addEventListener("click", (e) => {
    if (e.target === dom.helpModal) closeHelpModal();
  });
  
  dom.openFiltersBtn?.addEventListener("click", openFiltersModal);
  dom.closeFiltersModal?.addEventListener("click", closeFiltersModal);
  dom.applyFiltersBtn?.addEventListener("click", () => {
    closeFiltersModal();
    render();
  });
  dom.resetFiltersModalBtn?.addEventListener("click", () => {
    clearFilters();
    closeFiltersModal();
  });
  dom.filterModal?.addEventListener("click", (e) => {
    if (e.target === dom.filterModal) closeFiltersModal();
  });
  
  dom.downloadCsvBtn.addEventListener("click", () => exportLibraryCsv(state.items, dom.backupStatusBadge));

  if (dom.typeFilterBar) {
    dom.typeFilterBar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-type-filter]");
      if (!btn) return;
      state.typeFilter = btn.dataset.typeFilter || "all";

      dom.typeFilterBar.querySelectorAll("[data-type-filter]").forEach((pill) => {
        const isActive = pill === btn;
        pill.classList.toggle("active", isActive);
        pill.setAttribute("aria-pressed", String(isActive));
      });

      render();
    });
  }

  if (dom.clearListBtn) {
    dom.clearListBtn.addEventListener("click", clearCurrentTabList);
  }

  for (const el of [dom.editTitle, dom.editYear]) {
    el?.addEventListener("input", updateEditDuplicateWarning);
  }
  for (const el of [dom.editType, dom.editStatus]) {
    el?.addEventListener("change", updateEditDuplicateWarning);
  }

  window.addEventListener("resize", syncLayoutOffsets);
}

function clearFilters() {
  state.searchQuery = "";
  state.typeFilter = "all";
  state.onlyNeedsRename = false;
  state.onlyDuplicates = false;
  state.onlyGaps = false;
  state.onlyUpgrades = false;
  state.onlyProbeFailed = false;
  state.detailsFilter = "all";
  state.codecFilter = "all";

  if (dom.searchInput) dom.searchInput.value = "";
  syncFilterInputsFromState();

  if (dom.typeFilterBar) {
    dom.typeFilterBar.querySelectorAll("[data-type-filter]").forEach((pill) => {
      const isAll = pill.dataset.typeFilter === "all";
      pill.classList.toggle("active", isAll);
      pill.setAttribute("aria-pressed", String(isAll));
    });
  }

  render();
}

function syncLayoutOffsets() {
  const header = document.getElementById("appHeader");
  if (!header) return;
  const headerHeight = header.getBoundingClientRect().height;
  if (dom.azBar) {
    dom.azBar.style.top = `${Math.round(headerHeight + 6)}px`;
    dom.azBar.style.maxHeight = `calc(100dvh - ${Math.round(headerHeight + 18)}px)`;
  }
  document.documentElement.style.setProperty("--header-offset", `${Math.round(headerHeight + 12)}px`);
}

function clearCurrentTabList() {
  const label = state.activeTab === "wishlist" ? "Wishlist" : "Owned Library";
  const confirmed = window.confirm(`Clear all items in ${label}? Export a .CSV first if you want a backup.`);
  if (!confirmed) return;

  state.items = state.items.filter((item) => item.status !== state.activeTab);
  state.lastDeleted = null;
  saveLibraryState(state.items, state.settings);
  render();
}

function getActiveFilterCount() {
  let count = 0;
  if (state.searchQuery.trim()) count += 1;
  if (state.typeFilter !== "all") count += 1;
  if (state.onlyNeedsRename) count += 1;
  if (state.onlyDuplicates) count += 1;
  if (state.onlyGaps) count += 1;
  if (state.onlyUpgrades) count += 1;
  if (state.onlyProbeFailed) count += 1;
  if (state.detailsFilter && state.detailsFilter !== "all") count += 1;
  if (state.codecFilter && state.codecFilter !== "all") count += 1;
  return count;
}

async function loadAppVersion() {
  try {
    const res = await fetch("./version.json", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const version = String(data?.version || "").trim();
    if (version && dom.appVersionLabel) {
      dom.appVersionLabel.textContent = `Version ${version}`;
    }
  } catch (err) {
    console.warn("Could not read version.json:", err);
  }
}

function hasCompleteDetails(item) {
  const res = item.resolution || detectResolution(item.title, item.path);
  const size = Number(item.sizeBytes) || 0;
  return Boolean(res) && size > 0;
}

function formatMatchSummary(match) {
  const loc = match.status === "wishlist" ? "Wishlist" : "Owned";
  const parts = [loc];
  if (match.year) parts.push(match.year);
  if (match.resolution) parts.push(match.resolution);
  if (match.type === "tv" && Array.isArray(match.seasons) && match.seasons.length) {
    parts.push(formatSeasonRange(match.seasons));
  }
  return parts.join(" · ");
}

function updateEditDuplicateWarning() {
  if (!dom.duplicateWarning) return;

  const title = dom.editTitle?.value.trim() || "";
  if (!title) {
    dom.duplicateWarning.classList.add("hidden");
    dom.duplicateWarning.textContent = "";
    return;
  }

  const editingId = dom.editId?.value || "";
  const candidate = {
    id: editingId,
    status: dom.editStatus?.value === "wishlist" ? "wishlist" : "owned",
    type: dom.editType?.value === "tv" ? "tv" : "movie",
    title,
    year: dom.editYear?.value.trim() || ""
  };

  const pool = state.items.filter((it) => it.id !== editingId);
  const { exactMatches, titleOnlyMatches } = findWishlistMatches(pool, candidate);

  if (exactMatches.length > 0) {
    const summary = exactMatches.slice(0, 2).map(formatMatchSummary).join(" | ");
    dom.duplicateWarning.textContent =
      `Already exists (${exactMatches.length}): ${summary}. You can still save if you want a different cut, encode, or resolution.`;
    dom.duplicateWarning.classList.remove("hidden");
    return;
  }

  if (titleOnlyMatches.length > 0) {
    const years = Array.from(
      new Set(titleOnlyMatches.map((m) => m.year || "no year"))
    ).join(", ");
    dom.duplicateWarning.textContent =
      `Similar title found with different year (${years}). Double-check before saving.`;
    dom.duplicateWarning.classList.remove("hidden");
    return;
  }

  dom.duplicateWarning.classList.add("hidden");
  dom.duplicateWarning.textContent = "";
}

function openFiltersModal() {
  if (!dom.filterModal) return;
  syncFilterInputsFromState();
  dom.filterModal.classList.remove("hidden");
}

function closeFiltersModal() {
  dom.filterModal?.classList.add("hidden");
}
  
function openHelpModal() {
  dom.helpModal?.classList.remove("hidden");
}

function closeHelpModal() {
  dom.helpModal?.classList.add("hidden");
}

function resetViewPreferences() {
  state.settings = { ...DEFAULT_SETTINGS };
  if (dom.settingShowDelete) dom.settingShowDelete.checked = Boolean(state.settings.showDelete);
  if (dom.settingSimpleView) dom.settingSimpleView.checked = Boolean(state.settings.simpleView);
  if (dom.settingGroupTv) dom.settingGroupTv.checked = Boolean(state.settings.groupTv);
  if (dom.settingStripExt) dom.settingStripExt.checked = Boolean(state.settings.stripExt);
  saveLibraryState(state.items, state.settings);
  render();
}

function showSwUpdateToast(registration) {
  const waiting = registration?.waiting;
  if (!waiting || !dom.swUpdateToast) return;

  dom.swUpdateToast.classList.remove("hidden");

  dom.reloadSwBtn?.addEventListener(
    "click",
    () => {
      dom.reloadSwBtn.disabled = true;
      waiting.postMessage({ type: "SKIP_WAITING" });
    },
    { once: true }
  );

  dom.dismissSwToastBtn?.addEventListener(
    "click",
    () => dom.swUpdateToast.classList.add("hidden"),
    { once: true }
  );
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("./service-worker.js");
      if (reg.waiting) {
        showSwUpdateToast(reg);
      }
      reg.addEventListener("updatefound", () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            showSwUpdateToast(reg);
          }
        });
      });
    } catch (err) {
      console.error("Service worker registration failed:", err);
    }
  });
}

function setLibraryLoading(isLoading, message = "Loading library…") {
  if (!dom.libraryContainer) return;
  if (!isLoading) return;

  dom.libraryContainer.innerHTML = `
    <div class="loading-state" role="status">
      <span class="loading-spinner" aria-hidden="true"></span>
      <span>${message}</span>
    </div>
  `;
}

function syncFilterInputsFromState() {
  if (dom.filterNeedsRename) dom.filterNeedsRename.checked = Boolean(state.onlyNeedsRename);
  if (dom.filterDuplicates) dom.filterDuplicates.checked = Boolean(state.onlyDuplicates);
  if (dom.filterGaps) dom.filterGaps.checked = Boolean(state.onlyGaps);
  if (dom.filterUpgrades) dom.filterUpgrades.checked = Boolean(state.onlyUpgrades);
  if (dom.filterProbeFailed) dom.filterProbeFailed.checked = Boolean(state.onlyProbeFailed);
  if (dom.filterDetailsState) dom.filterDetailsState.value = state.detailsFilter || "all";
  if (dom.filterCodec) dom.filterCodec.value = state.codecFilter || "all";
}

function toggleQuickFilter(key) {
  state[key] = !state[key];
  syncFilterInputsFromState();
  render();
}

function renderLibraryStorageSummary() {
  if (!dom.libraryStorageSummary) return;

  const owned = state.items.filter((it) => it.status === "owned");
  const movieCount = owned.filter((it) => it.type === "movie").length;
  const tvCount = owned.filter((it) => it.type === "tv").length;

  const seenPaths = new Set();
  let totalBytes = 0;

  for (const it of owned) {
    const fileSizes = it?.fileSizes && typeof it.fileSizes === "object" ? it.fileSizes : null;
    const sizeEntries = fileSizes ? Object.entries(fileSizes) : [];

    if (sizeEntries.length > 0) {
      for (const [rawPath, rawBytes] of sizeEntries) {
        const key = normalizePathKey(rawPath);
        const bytes = Math.max(0, Number(rawBytes) || 0);
        if (key && seenPaths.has(key)) continue;
        if (key) seenPaths.add(key);
        totalBytes += bytes;
      }
    } else {
      const primaryPath = Array.isArray(it?.paths) && it.paths.length
        ? normalizePathKey(it.paths[0])
        : it?.path
          ? normalizePathKey(it.path)
          : "";
      if (primaryPath && seenPaths.has(primaryPath)) continue;
      if (primaryPath) seenPaths.add(primaryPath);
      totalBytes += Math.max(0, Number(it?.sizeBytes) || 0);
    }
  }

  const sizeText = formatFileSize(totalBytes) || "0 B";
  dom.libraryStorageSummary.textContent =
    `Total: ${movieCount} ${movieCount === 1 ? "movie" : "movies"} · ` +
    `${tvCount} ${tvCount === 1 ? "show" : "shows"} · ${sizeText}`;
}

function initScanner() {
  scanner = createScanner({
    state,
    dom,
    makeId,
    render,
    setScanStatus,
    setScanningUi,
    setLibraryLoading
  });
}

function initLibraryView() {
  libraryView = createLibraryView({
    state,
    dom,
    hasCompleteDetails,
    getActiveFilterCount,
    syncLayoutOffsets,
    toggleQuickFilter,
    openEditModal,
    moveWishlistToOwned,
    markFixed,
    deleteItem,
    addMissingSeasonsToWishlist
  });
}

function render() {
  libraryView?.render();
}

document.addEventListener("DOMContentLoaded", () => {
  cacheDom();
  initLibraryView();
  initScanner();
  renderAzBar();
  bindEvents();
  setLibraryLoading(true, "Loading library…");

  requestAnimationFrame(() => {
    const loaded = loadLibraryState(makeId);
    state.items = loaded.items;
    state.settings = { ...DEFAULT_SETTINGS, ...loaded.settings };
    render();
    registerServiceWorker();
  });
});


      