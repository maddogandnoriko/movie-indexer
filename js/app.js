// UI/event coordinator
import {
  normalizeTitleForKey,
  formatSeasonRange,
  detectResolution,
} from "./media.js";

import {
  DEFAULT_SETTINGS,
  loadLibraryState,
  saveLibraryState,
  exportLibraryCsv,
  parseTextOrCsvList
} from "./storage.js";

import { createLibraryView, collectAvailableGenres } from "./library-view.js";
import { createEditModal } from "./edit-modal.js";
import { createUiChrome } from "./ui-chrome.js";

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
  probeStatusFilter: "all" ,
  subtitleFilter: "all",
  genreFilter: "all"
};

const dom = {};
let scanner = null;
let libraryView = null;
let editModal = null;
let uiChrome = null;

function cacheDom() {
  const ids = [
    "appHeader",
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
    "editAudio",
    "filterSubtitles",
    "checkUpdatesBtn",
    "updateStatusText",
    "filterGenre",
    "editGenre",
    "editCustomGenre",
    "editGenreChips",
    "clearGenresBtn"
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

function bindEvents() {
  dom.openAddBtn.addEventListener("click", () => editModal?.openEditModal(null));
  dom.openHelpBtn?.addEventListener("click", openHelpModal);
  dom.openSettingsBtn.addEventListener("click", uiChrome?.openSettingsModal);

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
      uiChrome?.closeSettingsModal();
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

  if (dom.filterSubtitles) {
    dom.filterSubtitles.addEventListener("change", (e) => {
      state.subtitleFilter = e.target.value || "all";
      render();
    });
  }

  if (dom.filterGenre) {
    dom.filterGenre.addEventListener("change", (e) => {
      state.genreFilter = e.target.value || "all";
      render();
    });
  }

  dom.dismissScanStatusBtn?.addEventListener("click", () => {
    uiChrome?.dismissScanStatus();
  });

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

  dom.closeSettingsModal.addEventListener("click", uiChrome?.closeSettingsModal);
  dom.resetViewPrefsBtn?.addEventListener("click", uiChrome?.resetViewPreferences);
  dom.saveSettingsBtn.addEventListener("click", uiChrome?.saveSettingsModal);

  dom.editModal.addEventListener("click", (e) => {
    if (e.target === dom.editModal) editModal?.closeEditModal();
  });
  dom.settingsModal.addEventListener("click", (e) => {
    if (e.target === dom.settingsModal) uiChrome?.closeSettingsModal();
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

  dom.checkUpdatesBtn?.addEventListener("click", () => {
    uiChrome?.checkForUpdates();
  });
  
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

  window.addEventListener("resize", () => uiChrome?.syncLayoutOffsets());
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
  state.subtitleFilter = "all"
  state.genreFilter = "all";
  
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
  if (state.subtitleFilter && state.subtitleFilter !== "all") count += 1;
  if (state.genreFilter && state.genreFilter !== "all") count += 1;

  return count;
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

function syncFilterInputsFromState() {
  if (dom.filterNeedsRename) dom.filterNeedsRename.checked = Boolean(state.onlyNeedsRename);
  if (dom.filterDuplicates) dom.filterDuplicates.checked = Boolean(state.onlyDuplicates);
  if (dom.filterGaps) dom.filterGaps.checked = Boolean(state.onlyGaps);
  if (dom.filterUpgrades) dom.filterUpgrades.checked = Boolean(state.onlyUpgrades);
  if (dom.filterProbeFailed) dom.filterProbeFailed.checked = Boolean(state.onlyProbeFailed);
  if (dom.filterDetailsState) dom.filterDetailsState.value = state.detailsFilter || "all";
  if (dom.filterCodec) dom.filterCodec.value = state.codecFilter || "all";
  if (dom.filterSubtitles) dom.filterSubtitles.value = state.subtitleFilter || "all";
  libraryView?.syncGenreFilterOptions?.();
  if (dom.filterGenre) dom.filterGenre.value = state.genreFilter || "all";
}

function toggleQuickFilter(key) {
  state[key] = !state[key];
  syncFilterInputsFromState();
  render();
}

function initLibraryView() {
  libraryView = createLibraryView({
    state,
    dom,
    hasCompleteDetails,
    getActiveFilterCount,
    syncLayoutOffsets: () => uiChrome?.syncLayoutOffsets(),
    toggleQuickFilter,
    openEditModal: (item) => editModal?.openEditModal(item),
    moveWishlistToOwned,
    markFixed,
    deleteItem,
    addMissingSeasonsToWishlist,
    toggleItemGenre,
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
    render, 
    populateGenreSelect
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

function setScanStatus(message, mode = "active", autoHideMs = 0) {
  uiChrome?.setScanStatus(message, mode, autoHideMs);
}

function setScanningUi(isScanning) {
  uiChrome?.setScanningUi(isScanning);
}

function setLibraryLoading(isLoading, message = "Loading library…") {
  uiChrome?.setLibraryLoading(isLoading, message);
}

export function normalizeGenres(rawGenres) {
  const list = Array.isArray(rawGenres)
    ? rawGenres
    : typeof rawGenres === "string"
      ? rawGenres.split(",")
      : [];

  const seen = new Map();
  for (const entry of list) {
    const clean = String(entry || "").trim().replace(/\s+/g, " ");
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, key === "anime" ? "Anime" : clean);
    }
  }
  return Array.from(seen.values());
}

function toggleItemGenre(itemId, genre) {
  const item = state.items.find((it) => it.id === itemId);
  if (!item) return;

  const normalizedGenre = normalizeGenres([genre])[0];
  if (!normalizedGenre) return;

  const current = new Set(normalizeGenres(item.genres).map((g) => g.toLowerCase()));
  const key = normalizedGenre.toLowerCase();
  if (current.has(key)) {
    current.delete(key);
  } else {
    current.add(key);
  }

  const next = normalizeGenres(Array.from(current));
  if (next.length > 0) {
    item.genres = next;
  } else {
    delete item.genres;
  }

  saveLibraryState(state.items, state.settings);
  render();
}




export function diagnoseStorage(items = [], settings = {}) {
  const report = {
    origin: window.location.origin,
    existingLen: 0,
    payloadChars: 0,
    writeOk: false,
    error: null
  };

  try {
    const existing = localStorage.getItem("savedMediaLibrary");
    report.existingLen = existing ? existing.length : 0;
  } catch (err) {
    report.error = `read: ${err?.name || err}`;
    return report;
  }

  try {
    const payload = JSON.stringify(items);
    report.payloadChars = payload.length;
    const probeKey = "__storage_probe__";
    localStorage.setItem(probeKey, payload.slice(0, 1024));
    localStorage.removeItem(probeKey);

    localStorage.setItem("savedMediaLibrary", payload);
    localStorage.setItem("mediaIndexerSettings", JSON.stringify(settings));
    report.writeOk = true;
  } catch (err) {
    report.error = `${err?.name || "Error"}: ${err?.message || err}`;
  }

  return report;
}




document.addEventListener("DOMContentLoaded", () => {
  cacheDom();
  uiChrome = createUiChrome({ state, dom, render });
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




  
  
// Helper in js/app.js (imported from ./library-view.js: collectAvailableGenres)
function populateGenreSelect(selectEl, selectedGenre = "") {
  if (!selectEl) return;

  const baseGenres = collectAvailableGenres(state.items);
  const cleanSelected = normalizeGenres(selectedGenre ? [selectedGenre] : [])[0] || "";
  const seen = new Set(baseGenres.map((g) => g.toLowerCase()));
  const options = [...baseGenres];

  if (cleanSelected && !seen.has(cleanSelected.toLowerCase())) {
    options.push(cleanSelected);
  }

  const frag = document.createDocumentFragment();
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.textContent = "None";
  frag.appendChild(noneOpt);

  for (const genre of options) {
    const opt = document.createElement("option");
    opt.value = genre;
    opt.textContent = genre;
    frag.appendChild(opt);
  }

  selectEl.replaceChildren(frag);
  selectEl.value = cleanSelected;
}
