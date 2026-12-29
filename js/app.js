

and initialize it right after 
  cacheDom() (before initEditModal() and initLibraryView()) 
with { state, dom, render }.   

// UI/event coordinator
import {
  stripExtension,
  normalizeTitleForKey,
  formatSeasonRange,
  parseMediaEntry,
  detectResolution,
  formatFileSize,
  normalizePathKey,
  mergeFileSizeMaps,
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

import { createLibraryView } from "./library-view.js";
import { createEditModal } from "./edit-modal.js";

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
let editModal = null;
let uiChrome = null;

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
  dom.openAddBtn.addEventListener("click", () => editModal?.openEditModal(null));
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
      editModal?.closeEditModal();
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
    dom.cancelScanBtn.addEventListener("click", () => {
      scanner?.cancelActiveScan();
    });
  }

  dom.undoDeleteBtn.addEventListener("click", undoDelete);
  
  dom.scanFolderBtn.addEventListener("click", async () => {
    try {
      const activeScanner = await getScanner();
      await activeScanner.handleScanFolder();
    } catch (err) {
      console.error("Failed to load scanner:", err);
      setScanStatus("Could not load scanner module.", "error", 5000);
    }
  });

  dom.fileInput.addEventListener("change", async (e) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    e.target.value = "";
    try {
      const activeScanner = await getScanner();
      await activeScanner.processFileList(files);
    } catch (err) {
      console.error("Failed to process selected files:", err);
      setScanStatus("Could not import selected files.", "error", 5000);
    }
  });

  dom.closeEditModal.addEventListener("click", () => editModal?.closeEditModal());
  dom.cancelEditBtn.addEventListener("click", () => editModal?.closeEditModal());

  dom.editType.addEventListener("change", () => editModal?.toggleTvFields());
  dom.editForm.addEventListener("submit", (e) => editModal?.handleEditSubmit(e));

  dom.closeSettingsModal.addEventListener("click", closeSettingsModal);
  dom.resetViewPrefsBtn?.addEventListener("click", resetViewPreferences);
  dom.saveSettingsBtn.addEventListener("click", saveSettingsModal);

  dom.editModal.addEventListener("click", (e) => {
    if (e.target === dom.editModal) editModal?.closeEditModal();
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
    el?.addEventListener("input", () => editModal?.updateEditDuplicateWarning());
  }
  for (const el of [dom.editType, dom.editStatus]) {
    el?.addEventListener("change", () => editModal?.updateEditDuplicateWarning());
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

function initLibraryView() {
  libraryView = createLibraryView({
    state,
    dom,
    hasCompleteDetails,
    getActiveFilterCount,
    syncLayoutOffsets,
    toggleQuickFilter,
    moveWishlistToOwned,
    markFixed,
    deleteItem,
    addMissingSeasonsToWishlist,
    openEditModal: (item) => editModal?.openEditModal(item)
  });
}

function render() {
  libraryView?.render();
}

function initEditModal() {
  editModal = createEditModal({
    state,
    dom,
    makeId,
    render
  });
}

let scannerPromise = null;

async function getScanner() {
  if (scanner) return scanner;
  if (!scannerPromise) {
    scannerPromise = import("./scanner.js")
      .then(({ createScanner }) => {
        scanner = createScanner({
          state,
          dom,
          makeId,
          render,
          setScanStatus,
          setScanningUi,
          setLibraryLoading
        });
        return scanner;
      })
      .catch((err) => {
        scannerPromise = null;
        throw err;
      });
  }
  return scannerPromise;
}

document.addEventListener("DOMContentLoaded", () => {
  cacheDom();
  createUiChrome({ state, dom, render });
  initEditModal();
  initLibraryView();
  renderAzBar();
  bindEvents();
  setLibraryLoading(true, "Loading library…");

  requestAnimationFrame(() => {
    const loaded = loadLibraryState(makeId);
    state.items = loaded.items;
    state.settings = { ...DEFAULT_SETTINGS, ...loaded.settings };
    render();
    uiChrome?.registerServiceWorker();
  });
});





