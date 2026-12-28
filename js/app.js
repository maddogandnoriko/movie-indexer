// UI/event coordinator

import {
  VIDEO_EXT_RE,
  stripExtension,
  normalizeTitleForKey,
  sortKeyTitle,
  parseSeasonInput,
  formatSeasonRange,
  parseMediaEntry,
  mergeMediaEntry,
  detectResolution,
  formatFileSize,
  parseSizeInput,
  analyzeTvGaps,
  getMediaMatchKey,
  inspectDuplicateAndUpgradeGroups,
  normalizePathKey,
  mergeFileSizeMaps,
  getTitleYearMatchKey,
  findWishlistMatches,
  detectCodec,
  SUBTITLE_EXT_RE, 
  getSubtitleStemAndLang,
  formatBitrate
} from "./media.js";

import {
  DEFAULT_SETTINGS,
  loadLibraryState,
  saveLibraryState,
  updateBackupBadge,
  exportLibraryCsv,
  parseTextOrCsvList
} from "./storage.js";

import { probeMediaFile } from "./media-probe.js";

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

function getDisplayedItems() {
  const tabItems = state.items.filter((it) => it.status === state.activeTab);
  const dupUpgradeMap = inspectDuplicateAndUpgradeGroups(tabItems);
  const q = state.searchQuery.trim().toLowerCase();

  let filtered = tabItems.filter((it) => {
    if (state.typeFilter !== "all" && it.type !== state.typeFilter) {
      return false;
    }

    if (q) {
      const hay = `${it.title} ${it.year} ${it.path} ${formatSeasonRange(it.seasons)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    const key = getMediaMatchKey(it);
    const info = dupUpgradeMap.get(key) || { isDuplicate: false, hasUpgrade: false };

    if (state.activeTab === "owned") {
      if (state.onlyNeedsRename && !it.needsRename) return false;
      if (state.onlyDuplicates && !info.isDuplicate) return false;
      if (state.onlyProbeFailed && !it.probeFailed) return false;
      if (state.detailsFilter === "complete" && !hasCompleteDetails(it)) return false;
      if (state.detailsFilter === "missing" && hasCompleteDetails(it)) return false;
      if (state.codecFilter && state.codecFilter !== "all") {
        const codecs = collectCodecBadges(it).map((c) => c.toUpperCase());
        if (!codecs.includes(state.codecFilter.toUpperCase())) return false;
      }
    }
  
    return true;
  });

  const ownedRawItems =
    state.activeTab === "owned"
      ? getOwnedRawItemsForTriage(filtered, dupUpgradeMap)
      : [];
  
  if (state.activeTab === "owned" && state.settings.groupTv) {
    const groupedMap = new Map();
    const nonGrouped = [];

    for (const it of filtered) {
      if (it.type === "tv" && !it.needsRename) {
        const key = `tv:${normalizeTitleForKey(it.title)}`;
        const initialRes = it.resolution ? [it.resolution] : [];
        const initialCodecs = collectCodecBadges(it);
        const initialAudios = collectAudioBadges(it);
        
        if (!groupedMap.has(key)) {
          const itemSizes = mergeFileSizeMaps(it.fileSizes, null, it.path, it.sizeBytes);
          const computedSize =
            itemSizes.size > 0
              ? Array.from(itemSizes.values()).reduce((sum, n) => sum + n, 0)
              : Number(it.sizeBytes) || 0;
          groupedMap.set(key, {
            ...it,
            seasons: [...(it.seasons || [])],
            episodes: Number(it.episodes) || 0,
            fileSizes: Object.fromEntries(itemSizes),
            paths: collectNormalizedPaths(it),
            sizeBytes: computedSize,
            resolutions: [...initialRes],
            codecs: [...initialCodecs],
            audios: [...initialAudios],
            audioTrackCount: Number(it.audioTrackCount) > 0 ? Number(it.audioTrackCount) : null,
            audioLanguages: Array.isArray(it.audioLanguages) ? [...it.audioLanguages] : [],
            hasSubtitles: Boolean(it.hasSubtitles),
            hasExternalSubtitles: Boolean(it.hasExternalSubtitles),
            externalSubtitleLangs: Array.isArray(it.externalSubtitleLangs) ? [...it.externalSubtitleLangs] : []
          });
        } else {
          const g = groupedMap.get(key);
          const sSet = new Set([...g.seasons, ...(it.seasons || [])]);
          
          const hadMap =
            (g.fileSizes && Object.keys(g.fileSizes).length > 0) ||
            (it.fileSizes && Object.keys(it.fileSizes).length > 0);
          const mergedSizes = mergeFileSizeMaps(g.fileSizes, it.fileSizes);
          g.paths = collectNormalizedPaths({ paths: [...(g.paths || []), ...(it.paths || [])], path: it.path, fileSizes: mergedSizes });
          g.seasons = Array.from(sSet).sort((a, b) => a - b);
          g.episodes += Number(it.episodes) || 0;

          if (mergedSizes.size > 0) {
            const incomingPaths = Array.isArray(it.paths) && it.paths.length > 0
              ? it.paths
              : it.path
                ? [it.path]
                : [];
            for (const p of incomingPaths) {
              const nk = normalizePathKey(p);
              if (nk && !mergedSizes.has(nk) && Number(it.sizeBytes) > 0 && incomingPaths.length === 1) {
                mergedSizes.set(nk, Number(it.sizeBytes));
              }
            }
            g.fileSizes = Object.fromEntries(mergedSizes);
            g.sizeBytes = Array.from(mergedSizes.values()).reduce((sum, n) => sum + n, 0);
          } else if (!hadMap) {
            g.sizeBytes = Math.max(Number(g.sizeBytes) || 0, Number(it.sizeBytes) || 0);
          }

          const nextDur = Number.isFinite(Number(it.durationSec))
            ? Number(it.durationSec)
            : null;
          
          if (nextDur === 0) {
            // Always surface a broken zero-duration episode on the grouped card
            g.durationSec = 0;
          } else if (g.durationSec === null && nextDur !== null) {
            g.durationSec = nextDur;
          }

          const rSet = new Set([...(g.resolutions || []), ...initialRes]);
          g.resolutions = Array.from(rSet);
          if (!g.year && it.year) g.year = it.year;

          const cSet = new Set([...(g.codecs || []), ...initialCodecs]);
          g.codecs = Array.from(cSet);

          g.audios = Array.from(new Set([...(g.audios || []), ...initialAudios]));
          
          const gCount = Number(g.audioTrackCount) || 0;
          const itCount = Number(it.audioTrackCount) || 0;
          const maxCount = Math.max(gCount, itCount);
          g.audioTrackCount = maxCount > 0 ? maxCount : null;
          g.audioLanguages = Array.from(
            new Set([...(g.audioLanguages || []), ...(it.audioLanguages || [])])
          );

          if (it.hasSubtitles) g.hasSubtitles = true;

          if (it.hasExternalSubtitles) g.hasExternalSubtitles = true;
          g.externalSubtitleLangs = Array.from(
            new Set([
              ...(g.externalSubtitleLangs || []),
              ...(it.externalSubtitleLangs || [])
            ])
          );
        }
      } else {
        nonGrouped.push(it);
      }
    }

    filtered = [...groupedMap.values(), ...nonGrouped];
  }

  const ownedKeys = new Set();
  const ownedTitleKeys = new Set();
  const wishlistCounts = new Map();

  for (const it of state.items) {
    if (!it || !it.title) continue;
    const matchKey = getTitleYearMatchKey(it);
    const titleKey = `${it.type || "movie"}:${normalizeTitleForKey(it.title)}`;

    if (it.status === "owned") {
      if (matchKey) ownedKeys.add(matchKey);
      if (titleKey) ownedTitleKeys.add(titleKey);
    } else if (it.status === "wishlist") {
      if (matchKey) {
        wishlistCounts.set(matchKey, (wishlistCounts.get(matchKey) || 0) + 1);
      }
    }
  }

  let decorated = filtered.map((it) => {
    const key = getMediaMatchKey(it);
    const matchKey = getTitleYearMatchKey(it);
    const titleKey = `${it.type || "movie"}:${normalizeTitleForKey(it.title)}`;
    const info = dupUpgradeMap.get(key) || {
      isDuplicate: false,
      hasUpgrade: false,
      highestResolution: it.resolution || "",
      upgradeFromResolutions: []
    };

    const alreadyOwned =
      it.status === "wishlist" && Boolean(matchKey) && ownedKeys.has(matchKey);
    const possiblyOwned =
      it.status === "wishlist" &&
      !alreadyOwned &&
      Boolean(titleKey) &&
      ownedTitleKeys.has(titleKey);

    return {
      ...it,
      isDuplicate: info.isDuplicate,
      hasUpgrade: info.hasUpgrade,
      highestResolution: info.highestResolution,
      upgradeFromResolutions: info.upgradeFromResolutions,
      alreadyOwned,
      possiblyOwned,
      isWishlistDup:
        it.status === "wishlist" &&
        Boolean(matchKey) &&
        (wishlistCounts.get(matchKey) || 0) > 1
    };
  });
  
  if (state.activeTab === "owned") {
    if (state.onlyGaps) {
      decorated = decorated.filter((it) => it.type === "tv" && analyzeTvGaps(it).hasGaps);
    }
    if (state.onlyUpgrades) {
      decorated = decorated.filter((it) => it.hasUpgrade);
    }
  }

  decorated.sort((a, b) => sortKeyTitle(a.title).localeCompare(sortKeyTitle(b.title)));
 
  return { items: decorated, ownedRawItems };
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

function render() {
  const ownedTotal = state.items.filter((i) => i.status === "owned").length;
  const wishlistTotal = state.items.filter((i) => i.status === "wishlist").length;

  dom.ownedCount.textContent = String(ownedTotal);
  dom.wishlistCount.textContent = String(wishlistTotal);


  const { items: displayedItems, ownedRawItems } = getDisplayedItems();  
  const isOwned = state.activeTab === "owned";
  
  dom.tabOwned.classList.toggle("active", isOwned);
  dom.tabOwned.setAttribute("aria-selected", String(isOwned));
  dom.tabWishlist.classList.toggle("active", !isOwned);
  dom.tabWishlist.setAttribute("aria-selected", String(!isOwned));
  dom.undoDeleteBtn.classList.toggle("hidden", !state.lastDeleted);
  
  const activeCount = isOwned ? getActiveFilterCount() : 0;

  if (dom.openFiltersBtn) {
    dom.openFiltersBtn.classList.toggle("hidden", !isOwned);
  }
  
  if (dom.filterBadge) {
    dom.filterBadge.textContent = activeCount > 0 ? String(activeCount) : "";
    dom.filterBadge.classList.toggle("hidden", activeCount === 0);
  }
  
  renderTriageSummaryBar(displayedItems, isOwned, ownedRawItems);
  dom.libraryContainer.innerHTML = "";
  
  const tabTotal = isOwned ? ownedTotal : wishlistTotal;
  const summary = document.createElement("div");
  summary.className = "results-count";
  summary.textContent =
    displayedItems.length === tabTotal
      ? `Showing ${displayedItems.length} ${displayedItems.length === 1 ? "title" : "titles"}`
      : `Showing ${displayedItems.length} of ${tabTotal} ${tabTotal === 1 ? "title" : "titles"}`;
  dom.libraryContainer.appendChild(summary);

  if (!displayedItems.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = isOwned
      ? "No owned movies or shows match your current filter."
      : "Your wishlist is empty. Add titles you are looking for!";
    dom.libraryContainer.appendChild(empty);
    return;
  }

  let currentLetter = "";
  for (const item of displayedItems) {
    const firstChar = (sortKeyTitle(item.title)[0] || "#").toUpperCase();
    const bucketLetter = /[A-Z]/.test(firstChar) ? firstChar : "#";
    if (bucketLetter !== currentLetter) {
      currentLetter = bucketLetter;
      const heading = document.createElement("h2");
      heading.id = `letter-${bucketLetter}`;
      heading.className = "section-heading";
      heading.textContent = bucketLetter;
      dom.libraryContainer.appendChild(heading);
    }

    const card = document.createElement("article");
    card.className = "media-card";
    card.addEventListener("click", () => openEditModal(item));

    const top = document.createElement("div");
    top.className = "card-top";

    const titleEl = document.createElement("div");
    titleEl.className = "card-title";
    const displayTitle = state.settings.stripExt ? stripExtension(item.title) : item.title;
    titleEl.textContent = item.year ? `${displayTitle} (${item.year})` : displayTitle;

    const badges = document.createElement("div");
    badges.className = "badges";
    
    let gapInfo = null;
    if (item.type === "tv") {
      const tvBadge = document.createElement("span");
      tvBadge.className = "badge badge-tv";
      const rangeText = formatSeasonRange(item.seasons);
      const epText = item.episodes > 0 ? `${item.episodes} ep` : "";
      tvBadge.textContent = ["TV", rangeText, epText].filter(Boolean).join(" · ");
      badges.appendChild(tvBadge);

      gapInfo = analyzeTvGaps(item);
      if (gapInfo.hasGaps && gapInfo.badgeText) {
        const gapBadge = document.createElement("span");
        gapBadge.className = "badge badge-warn";
        gapBadge.textContent = gapInfo.badgeText;
        if (gapInfo.episodeGapSummary) {
          gapBadge.title = gapInfo.episodeGapSummary;
        }
        badges.appendChild(gapBadge);
      }
    }

    if (item.needsRename) {
      const renameBadge = document.createElement("span");
      renameBadge.className = "badge badge-rename";
      renameBadge.textContent = "Needs Rename";
      badges.appendChild(renameBadge);
    }

    const status = item.probeStatus || (item.probeFailed ? "incomplete" : "");
    if (status === "broken") {
      const brokenBadge = document.createElement("span");
      brokenBadge.className = "badge badge-probe-broken";
      brokenBadge.textContent = "Broken File";
      brokenBadge.title = item.probeReason || "Container/track probe failed";
      badges.appendChild(brokenBadge);
    } else if (status === "unprobed") {
      const unprobedBadge = document.createElement("span");
      unprobedBadge.className = "badge badge-probe-unprobed";
      unprobedBadge.textContent = "Unprobed";
      unprobedBadge.title = item.probeReason || "File handle could not be read";
      badges.appendChild(unprobedBadge);
    } else if (item.probeFailed || status === "incomplete") {
      const probeBadge = document.createElement("span");
      probeBadge.className = "badge badge-probe-fail";
      probeBadge.textContent = "Probe Incomplete";
      probeBadge.title = item.probeReason || "Partial metadata";
      badges.appendChild(probeBadge);
    }

    if (item.isDuplicate) {
      const dupBadge = document.createElement("span");
      dupBadge.className = "badge badge-dup";
      dupBadge.textContent = "Duplicate";
      badges.appendChild(dupBadge);
    }

    if (item.hasUpgrade) {
      const upgradeBadge = document.createElement("span");
      upgradeBadge.className = "badge badge-upgrade";
      upgradeBadge.textContent = item.highestResolution
        ? `Upgrade: ${item.highestResolution}`
        : "Upgrade Available";
      badges.appendChild(upgradeBadge);
    }

    if (item.status === "wishlist") {
      if (item.alreadyOwned) {
        const ownedBadge = document.createElement("span");
        ownedBadge.className = "badge badge-success";
        ownedBadge.textContent = "Already Owned";
        badges.appendChild(ownedBadge);
      } else if (item.possiblyOwned) {
        const maybeOwnedBadge = document.createElement("span");
        maybeOwnedBadge.className = "badge badge-warn-subtle";
        maybeOwnedBadge.textContent = "Possibly Owned";
        badges.appendChild(maybeOwnedBadge);
      }

      if (item.isWishlistDup) {
        const dupWishlistBadge = document.createElement("span");
        dupWishlistBadge.className = "badge badge-dup";
        dupWishlistBadge.textContent = "Dup Wishlist";
        badges.appendChild(dupWishlistBadge);
      }
    }

    const resTag = item.resolution || detectResolution(item.title, item.path);
    const resBadgesToShow =
      Array.isArray(item.resolutions) && item.resolutions.length > 0
        ? item.resolutions
        : resTag
          ? [resTag]
          : [];

    for (const badgeLabel of resBadgesToShow) {
      const resBadge = document.createElement("span");
      resBadge.className = "badge badge-res";
      resBadge.textContent = badgeLabel;
      badges.appendChild(resBadge);
    }

    const runtimeText = formatDuration(item.durationSec);
    if (runtimeText) {
      const runtimeBadge = document.createElement("span");
      runtimeBadge.className = "badge badge-meta";
      runtimeBadge.textContent = runtimeText;
      runtimeBadge.title = `Runtime: ${runtimeText}`;
      badges.appendChild(runtimeBadge);
    }

    const codecBadgesToShow = collectCodecBadges(item);
    for (const codecLabel of codecBadgesToShow) {
      const codecBadge = document.createElement("span");
      codecBadge.className = "badge badge-codec";
      codecBadge.textContent = codecLabel;
      badges.appendChild(codecBadge);
    }

    const mixedRes = getMixedResolutions(item);
    if (mixedRes.length >= 2) {
      const mixedBadge = document.createElement("span");
      mixedBadge.className = "badge badge-mixed-res";
      mixedBadge.textContent = "Mixed Res";
      mixedBadge.title = `Mixed resolutions in series: ${mixedRes.join(" / ")}`;
      badges.appendChild(mixedBadge);
    }

const audioLangs = Array.isArray(item.audioLanguages) ? item.audioLanguages : [];
    const primaryLang = audioLangs[0] || "";
    const audioLabels = collectAudioBadges(item);

    for (const audioLabel of audioLabels) {
      const audioBadge = document.createElement("span");
      audioBadge.className = "badge badge-audio";
      const trimmed = String(audioLabel || "").trim();
      const hasLangSuffix = /:\s*[a-z]{2,3}\b/i.test(trimmed);

      audioBadge.textContent =
        primaryLang && !hasLangSuffix ? `${trimmed}: ${primaryLang}` : trimmed;
      badges.appendChild(audioBadge);
    }

    const audioTracks = Number(item.audioTrackCount) || 0;
    const extraLangs = audioLangs.slice(1);
    if (audioTracks > 1 || extraLangs.length > 0) {
      const trackBadge = document.createElement("span");
      trackBadge.className = "badge badge-audio-lang";
      if (audioTracks > 1 && audioLangs.length > 0) {
        trackBadge.textContent = `${audioTracks} audio · ${audioLangs.join("/")}`;
      } else if (audioTracks > 1) {
        trackBadge.textContent = `${audioTracks} audio`;
      } else {
        trackBadge.textContent = extraLangs.join("/");
      }
      trackBadge.title =
        `Audio tracks: ${audioTracks || "unknown"}` +
        (audioLangs.length ? ` (${audioLangs.join(", ")})` : "");
      badges.appendChild(trackBadge);
    }
    
    const audioTracks = Number(item.audioTrackCount) || 0;
    if (audioTracks > 1 || audioLangs.length > 0) {
      const trackBadge = document.createElement("span");
      trackBadge.className = "badge badge-audio-lang";   
      if (audioTracks > 1 && audioLangs.length > 0) {
        trackBadge.textContent = `${audioTracks} audio · ${audioLangs.join("/")}`;
      } else if (audioTracks > 1) {
        trackBadge.textContent = `${audioTracks} audio`;
      } else {
        trackBadge.textContent = audioLangs.join("/");
      }
      trackBadge.title =
        `Audio tracks: ${audioTracks || "unknown"}` +
        (audioLangs.length ? ` (${audioLangs.join(", ")})` : "");
      badges.appendChild(trackBadge);
    }

    if (item.hasSubtitles) {
      const subBadge = document.createElement("span");
      subBadge.className = "badge badge-sub";
      // subBadge.textContent = "Subs";
      subBadge.textContent = "CC";
      subBadge.title = "Embedded subtitle track detected";
      badges.appendChild(subBadge);
    }

    if (item.hasExternalSubtitles) {
      const extLangs = Array.isArray(item.externalSubtitleLangs) ? item.externalSubtitleLangs : [];
      const extBadge = document.createElement("span");
      extBadge.className = "badge badge-sub";
      extBadge.textContent = extLangs.length ? `SRT · ${extLangs.join("/").toUpperCase()}` : "SRT";
      extBadge.title = extLangs.length
        ? `External sidecar subtitles: ${extLangs.join(", ")}`
        : "External sidecar subtitle file detected";
      badges.appendChild(extBadge);
    }
        
    top.appendChild(titleEl);
    top.appendChild(badges);
    card.appendChild(top);

    const formattedSize = formatFileSize(item.sizeBytes);
    const bitrateText = item.type === "movie" ? formatBitrate(item.sizeBytes, item.durationSec) : "";

    if (!state.settings.simpleView && formattedSize) {
      const metaLine = document.createElement("div");
      metaLine.className = "card-meta";
      const fileCount = collectNormalizedPaths(item).length;
      const sizePart =
        item.type === "tv" && fileCount > 1
          ? `Size: ${formattedSize} (${fileCount} files)`
          : `Size: ${formattedSize}`;
      metaLine.textContent = bitrateText ? `${sizePart} · ~${bitrateText}` : sizePart;
      card.appendChild(metaLine);
    }
    
    const actions = document.createElement("div");
    actions.className = "card-actions";
    actions.addEventListener("click", (e) => e.stopPropagation());

    if (item.status === "wishlist") {
      const gotItBtn = document.createElement("button");
      gotItBtn.type = "button";
      gotItBtn.className = "btn btn-success";
      gotItBtn.textContent = "Got It";
      gotItBtn.addEventListener("click", () => moveWishlistToOwned(item.id));
      actions.appendChild(gotItBtn);
    }

    if (item.needsRename) {
      const markFixedBtn = document.createElement("button");
      markFixedBtn.type = "button";
      markFixedBtn.className = "btn btn-warn";
      markFixedBtn.textContent = "Mark Fixed";
      markFixedBtn.addEventListener("click", () => markFixed(item.id));
      actions.appendChild(markFixedBtn);
    }

    if (state.settings.showDelete) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-delete";
      delBtn.textContent = "×";
      delBtn.title = "Delete";
      delBtn.addEventListener("click", () => deleteItem(item.id));
      actions.appendChild(delBtn);
    }

    if (
      item.status === "owned" &&
      item.type === "tv" &&
      gapInfo &&
      gapInfo.missingSeasons.length > 0
    ) {
      const wishlistMissingBtn = document.createElement("button");
      wishlistMissingBtn.type = "button";
      wishlistMissingBtn.className = "btn btn-secondary";
      wishlistMissingBtn.textContent = `Wishlist ${formatSeasonRange(gapInfo.missingSeasons)}`;
      wishlistMissingBtn.addEventListener("click", () =>
        addMissingSeasonsToWishlist(item, gapInfo.missingSeasons)
      );
      actions.appendChild(wishlistMissingBtn);
    }

    if (actions.childElementCount > 0) {
      card.appendChild(actions);
    }
    
    const filePaths = collectNormalizedPaths(item);
    if (!state.settings.simpleView && item.type === "tv" && filePaths.length > 1) {
      const details = document.createElement("details");
      details.className = "card-details";
      details.addEventListener("click", (e) => e.stopPropagation());

      const summary = document.createElement("summary");
      summary.textContent = `Files (${filePaths.length})`;
      details.appendChild(summary);

      if (gapInfo?.hasEpisodeGaps) {
        const gapNote = document.createElement("div");
        gapNote.className = "file-gap-note";
        gapNote.textContent = `Episode gaps: ${gapInfo.episodeGapSummary}`;
        details.appendChild(gapNote);
      }

      const listEl = document.createElement("ul");
      listEl.className = "file-breakdown-list";
      const sizeMap = mergeFileSizeMaps(item.fileSizes, null);

      for (const p of filePaths) {
        const li = document.createElement("li");
        const nameSpan = document.createElement("span");
        nameSpan.className = "file-path";
        nameSpan.textContent = p;
        li.appendChild(nameSpan);

        const meta = [];
        const res = detectResolution("", p);
        const codec = detectCodec("", p);
        const bytes = sizeMap.get(normalizePathKey(p)) || 0;
        if (res) meta.push(res);
        if (codec) meta.push(codec);
        if (bytes > 0) meta.push(formatFileSize(bytes));

        if (meta.length) {
          const metaSpan = document.createElement("span");
          metaSpan.className = "file-meta";
          metaSpan.textContent = meta.join(" · ");
          li.appendChild(metaSpan);
        }
        listEl.appendChild(li);
      }

      details.appendChild(listEl);
      card.appendChild(details);
    }

    dom.libraryContainer.appendChild(card);
  }
  syncLayoutOffsets();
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

const SKIP_DIR_NAMES = new Set([
  ".git",
  ".thumbnails",
  "$recycle.bin",
  "system volume information"
]);

let scanStatusTimer = null;
let activeScanController = null;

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

function isSkippedRelativePath(relPath = "") {
  const parts = String(relPath || "").split("/").filter(Boolean);
  return parts.some((part, idx) => {
    const lower = part.toLowerCase();
    if (idx < parts.length - 1 && SKIP_DIR_NAMES.has(lower)) return true;
    return part.startsWith(".");
  });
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
    dom.cancelScanBtn.addEventListener("click", () => {
      if (activeScanController && !activeScanController.signal.aborted) {
        activeScanController.abort();
      }
    });
  }
  
  dom.undoDeleteBtn.addEventListener("click", undoDelete);
  dom.scanFolderBtn.addEventListener("click", handleScanFolder);

  dom.fileInput.addEventListener("change", async (e) => {
    if (e.target.files && e.target.files.length > 0) {
      await processFileList(Array.from(e.target.files));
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

          if (probe.resolution) entry.resolution = probe.resolution;
          entry.codec = probe.codec || detectCodec(name, relPath);
          entry.probeFailed = probe.probeFailed;
          entry.probeStatus = probe.probeStatus;
          entry.probeReason = probe.probeReason;
          entry.durationSec = probe.durationSec ?? entry.durationSec ?? null;
          entry.audio = probe.audio || entry.audio || "";
          entry.audioTrackCount = probe.audioTrackCount ?? entry.audioTrackCount ?? null;
          entry.audioLanguages = Array.isArray(probe.audioLanguages) && probe.audioLanguages.length
            ? Array.from(new Set([...(entry.audioLanguages || []), ...probe.audioLanguages]))
            : (entry.audioLanguages || []);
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

  // Recurse into subdirectories first so sibling/nested sidecars are indexed before merging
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
        (it) => it.status === "owned" && it.type === "tv" && normalizeTitleForKey(it.title) === key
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

  // Pass 1: index sidecar subtitles by directory (matching walkDirectoryHandle)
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

function collectNormalizedPaths(item) {
  const raw = [];
  if (Array.isArray(item?.paths)) raw.push(...item.paths);
  if (item?.path) raw.push(item.path);
  if (item?.fileSizes && typeof item.fileSizes === "object") {
    raw.push(...Object.keys(item.fileSizes));
  }

  const seen = new Set();
  const result = [];
  for (const p of raw) {
    const clean = String(p || "").replace(/\\/g, "/").trim();
    if (!clean) continue;
    const key = normalizePathKey(clean);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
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

function collectCodecBadges(item) {
  const list = [];
  if (Array.isArray(item?.codecs)) list.push(...item.codecs);
  if (item?.codec) list.push(item.codec);
  const detected = detectCodec(item?.title, item?.path);
  if (detected) list.push(detected);

  const paths = collectNormalizedPaths(item);
  for (const p of paths) {
    const pCodec = detectCodec("", p);
    if (pCodec) list.push(pCodec);
  }

  return Array.from(new Set(list.filter(Boolean)));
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

function collectAudioBadges(item) {
  const list = [];
  if (Array.isArray(item?.audios)) list.push(...item.audios);
  if (item?.audio) list.push(item.audio);
  return Array.from(new Set(list.filter(Boolean)));
}

function getMixedResolutions(item) {
  if (!item || item.type !== "tv") return [];
  const tiers = new Set(
    (Array.isArray(item.resolutions) ? item.resolutions : [])
      .map((r) => String(r || "").trim().toUpperCase())
      .filter(Boolean)
  );
  if (item.resolution) {
    tiers.add(String(item.resolution).trim().toUpperCase());
  }
  if (tiers.size < 2) return [];

  const order = ["SD", "HD", "4K"];
  return Array.from(tiers).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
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

function renderTriageSummaryBar(items, isOwned, rawOwnedItems = items) {  const existing = document.getElementById("triageSummaryBar");
  if (!isOwned || !dom.libraryContainer?.parentNode) {
    existing?.remove();
    return;
  }

  let gapCount = 0;
  let upgradeCount = 0;

  for (const item of items) {
    if (item.type === "tv" && analyzeTvGaps(item).hasGaps) {
      gapCount += 1;
    }
    if (item.hasUpgrade || (typeof getMixedResolutions === "function" && getMixedResolutions(item).length >= 2)) {
      upgradeCount += 1;
    }
  }

  const runtimeSource = isOwned ? rawOwnedItems : items;
  const totalRuntimeSec = sumDurationSeconds(runtimeSource);
  const totalRuntimeText = formatDuration(totalRuntimeSec);
  
  if (gapCount === 0 && upgradeCount === 0 && !totalRuntimeText) {
    existing?.remove();
    return;
  }
  
  const bar = existing || document.createElement("div");
  bar.id = "triageSummaryBar";
  bar.className = "triage-summary-bar";
  bar.replaceChildren();

  const parts = [];
  if (gapCount > 0) {
    const gapBtn = document.createElement("button");
    gapBtn.type = "button";
    gapBtn.className = `triage-chip${state.onlyGaps ? " is-active" : ""}`;
    gapBtn.setAttribute("aria-pressed", String(Boolean(state.onlyGaps)));
    gapBtn.textContent = `${gapCount} ${gapCount === 1 ? "show" : "shows"} with missing seasons`;
    gapBtn.addEventListener("click", () => toggleQuickFilter("onlyGaps"));
    parts.push(gapBtn);
  }

  if (upgradeCount > 0) {
    const upgBtn = document.createElement("button");
    upgBtn.type = "button";
    upgBtn.className = `triage-chip${state.onlyUpgrades ? " is-active" : ""}`;
    upgBtn.setAttribute("aria-pressed", String(Boolean(state.onlyUpgrades)));
    upgBtn.textContent = `${upgradeCount} upgrade ${upgradeCount === 1 ? "candidate" : "candidates"}`;
    upgBtn.addEventListener("click", () => toggleQuickFilter("onlyUpgrades"));
    parts.push(upgBtn);
  }

  if (totalRuntimeText) {
    const { probedCount, unprobedCount, totalUnique } = summarizeRuntimeCoverage(runtimeSource);
    const runtimeChip = document.createElement("span");
    runtimeChip.className = "triage-chip triage-runtime";
    runtimeChip.textContent = `Runtime: ${totalRuntimeText}`;
    runtimeChip.title =
      `Total probed runtime across ${totalUnique} ${totalUnique === 1 ? "entry" : "entries"} ` +
      `(${probedCount} probed, ${unprobedCount} without runtime)`;
    parts.push(runtimeChip);
  }

  parts.forEach((el, idx) => {
    if (idx > 0) {
      const sep = document.createElement("span");
      sep.className = "triage-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "·";
      bar.appendChild(sep);
    }
    bar.appendChild(el);
  });
                                                                          const header = document.getElementById("appHeader");
  const undoBar = document.getElementById("undoBar");
  const desiredParent = header || dom.libraryContainer.parentNode;
  const desiredNext = header ? (undoBar ? undoBar.nextSibling : null) : dom.libraryContainer;

  if (bar.parentNode !== desiredParent || (desiredNext && bar.nextSibling !== desiredNext)) {
    desiredParent.insertBefore(bar, desiredNext);
  }
}

function formatDuration(durationSec) {
  const sec = Number(durationSec);
  if (!Number.isFinite(sec) || sec <= 0) return "";

  const totalMinutes = Math.round(sec / 60);
  if (totalMinutes < 1) return "<1m";

  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function sumDurationSeconds(items) {
  const seenKeys = new Set();
  let total = 0;

  for (const item of items || []) {
    const sec = Number(item?.durationSec);
    if (!Number.isFinite(sec) || sec <= 0) continue;

    // Prefer primary path/id so re-merged or duplicate records don't double-count
    const primaryPath = Array.isArray(item?.paths) && item.paths.length
      ? String(item.paths[0]).trim().toLowerCase()
      : item?.path
        ? String(item.path).trim().toLowerCase()
        : "";
    const key = primaryPath || (item?.id != null ? `id:${item.id}` : "");

    if (key) {
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
    }

    total += sec;
  }

  return total;
}

function getOwnedRawItemsForTriage(filteredBeforeGrouping, dupUpgradeMap) {
  if (state.activeTab !== "owned") return [];

  const gapShowKeys = new Set();
  if (state.onlyGaps) {
    for (const it of filteredBeforeGrouping) {
      if (it.type === "tv" && analyzeTvGaps(it).hasGaps) {
        gapShowKeys.add(`tv:${normalizeTitleForKey(it.title)}`);
      }
    }
  }

  return filteredBeforeGrouping.filter((it) => {
    if (it.status !== "owned") return false;

    if (state.onlyGaps) {
      const key = `tv:${normalizeTitleForKey(it.title)}`;
      const hasGap = analyzeTvGaps(it).hasGaps || gapShowKeys.has(key);
      if (it.type !== "tv" || !hasGap) return false;
    }

    if (state.onlyUpgrades) {
      const info = dupUpgradeMap.get(getMediaMatchKey(it));
      if (!info?.hasUpgrade) return false;
    }

    return true;
  });
}

function summarizeRuntimeCoverage(items) {
  const seenKeys = new Set();
  let probedCount = 0;
  let unprobedCount = 0;
  let totalUnique = 0;

  for (const item of items || []) {
    const primaryPath = Array.isArray(item?.paths) && item.paths.length
      ? String(item.paths[0]).trim().toLowerCase()
      : item?.path
        ? String(item.path).trim().toLowerCase()
        : "";
    const key = primaryPath || (item?.id != null ? `id:${item.id}` : "");

    if (key) {
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
    }

    totalUnique += 1;
    const sec = Number(item?.durationSec);
    if (Number.isFinite(sec) && sec > 0) {
      probedCount += 1;
    } else {
      unprobedCount += 1;
    }
  }

  return { probedCount, unprobedCount, totalUnique };
}

function attachSidecarSubtitles(entries, sidecarsByDir) {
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

function recordSidecarSubtitle(sidecarsByDir, dirKey, fileName) {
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

document.addEventListener("DOMContentLoaded", () => {
  cacheDom();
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





















  
   