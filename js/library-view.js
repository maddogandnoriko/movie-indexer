import {
  stripExtension,
  normalizeTitleForKey,
  sortKeyTitle,
  formatSeasonRange,
  detectResolution,
  formatFileSize,
  analyzeTvGaps,
  getMediaMatchKey,
  inspectDuplicateAndUpgradeGroups,
  normalizePathKey,
  mergeFileSizeMaps,
  getTitleYearMatchKey,
  detectCodec,
  formatBitrate
} from "./media.js";

export function formatDuration(durationSec) {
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

export function sumDurationSeconds(items) {
  const seenKeys = new Set();
  let total = 0;

  for (const item of items || []) {
    const sec = Number(item?.durationSec);
    if (!Number.isFinite(sec) || sec <= 0) continue;

    // Prefer primary path/id so re-merged or duplicate records don't double-count
    const primaryPath =
      Array.isArray(item?.paths) && item.paths.length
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

export function summarizeRuntimeCoverage(items) {
  const seenKeys = new Set();
  let probedCount = 0;
  let unprobedCount = 0;
  let totalUnique = 0;

  for (const item of items || []) {
    const primaryPath =
      Array.isArray(item?.paths) && item.paths.length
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

export function collectNormalizedPaths(item) {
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

export function collectCodecBadges(item) {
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

export function collectAudioBadges(item) {
  const list = [];
  if (Array.isArray(item?.audios)) list.push(...item.audios);
  if (item?.audio) list.push(item.audio);
  return Array.from(new Set(list.filter(Boolean)));
}

export function collectGenreBadges(item) {
  const raw = Array.isArray(item?.genres) ? item.genres : [];
  const seen = new Map();
  for (const g of raw) {
    const clean = String(g || "").trim().replace(/\s+/g, " ");
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, key === "anime" ? "Anime" : clean);
    }
  }
  return Array.from(seen.values());
}

export function getMixedResolutions(item) {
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

export function collectAvailableGenres(items) {
  const genresByKey = new Map([["anime", "Anime"]]);

  for (const item of items || []) {
    for (const label of collectGenreBadges(item)) {
      const key = label.toLowerCase();
      if (!genresByKey.has(key)) {
        genresByKey.set(key, label);
      }
    }
  }

  const anime = genresByKey.get("anime");
  const custom = Array.from(genresByKey.entries())
    .filter(([key]) => key !== "anime")
    .map(([, label]) => label)
    .sort((a, b) => a.localeCompare(b));

  return [anime, ...custom];
}

export function createLibraryView({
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
  addMissingSeasonsToWishlist,
  toggleItemGenre
}) {
  if (!createLibraryView._outsideClickBound) {
    createLibraryView._outsideClickBound = true;
    document.addEventListener("click", (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target && (target.closest(".share-picker") || target.closest(".card-actions"))) {
        return;
      }
      document.querySelectorAll(".share-picker:not(.hidden)").forEach((picker) => {
        picker.classList.add("hidden");
      });
    });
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

  function syncGenreFilterOptions() {
    const select = dom.filterGenre;
    if (!select) return;

    const genres = collectAvailableGenres(state.items);
    const desiredValues = ["all", ...genres];
    const currentValues = Array.from(select.options).map((opt) => opt.value);

    const isSameList =
      currentValues.length === desiredValues.length &&
      currentValues.every((val, idx) => val === desiredValues[idx]);

    if (!isSameList) {
      const frag = document.createDocumentFragment();

      const allOpt = document.createElement("option");
      allOpt.value = "all";
      allOpt.textContent = "All Genres";
      frag.appendChild(allOpt);

      for (const genre of genres) {
        const opt = document.createElement("option");
        opt.value = genre;
        opt.textContent = genre;
        frag.appendChild(opt);
      }

      select.replaceChildren(frag);
    }

    const activeKey = String(state.genreFilter || "all").toLowerCase();
    const matched = desiredValues.find((val) => val.toLowerCase() === activeKey);

    if (!matched) {
      state.genreFilter = "all";
      select.value = "all";
    } else if (select.value !== matched) {
      select.value = matched;
    }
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
      const hasEmbedded = Boolean(it.hasSubtitles);
      const hasExternal = Boolean(it.hasExternalSubtitles);
      const hasAnySubs = hasEmbedded || hasExternal;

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

        if (state.subtitleFilter === "missing" && hasAnySubs) return false;
        if (state.subtitleFilter === "any" && !hasAnySubs) return false;
        if (state.subtitleFilter === "embedded" && !hasEmbedded) return false;
        if (state.subtitleFilter === "external" && !hasExternal) return false;
        if (state.genreFilter && state.genreFilter !== "all") {
          const genres = collectGenreBadges(it).map((g) => g.toLowerCase());
          if (!genres.includes(state.genreFilter.toLowerCase())) return false;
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
              externalSubtitleLangs: Array.isArray(it.externalSubtitleLangs)
                ? [...it.externalSubtitleLangs]
                : [],
              genres: collectGenreBadges(it)
            });
          } else {
            const g = groupedMap.get(key);
            const sSet = new Set([...g.seasons, ...(it.seasons || [])]);

            const hadMap =
              (g.fileSizes && Object.keys(g.fileSizes).length > 0) ||
              (it.fileSizes && Object.keys(it.fileSizes).length > 0);
            const mergedSizes = mergeFileSizeMaps(g.fileSizes, it.fileSizes);
            g.paths = collectNormalizedPaths({
              paths: [...(g.paths || []), ...(it.paths || [])],
              path: it.path,
              fileSizes: mergedSizes
            });
            g.seasons = Array.from(sSet).sort((a, b) => a - b);
            g.episodes += Number(it.episodes) || 0;

            if (mergedSizes.size > 0) {
              const incomingPaths =
                Array.isArray(it.paths) && it.paths.length > 0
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

            const nextDur = Number.isFinite(Number(it.durationSec)) ? Number(it.durationSec) : null;
            if (nextDur === 0) {
              g.durationSec = 0;
            } else if (g.durationSec === null && nextDur !== null) {
              g.durationSec = nextDur;
            }

            g.resolutions = Array.from(new Set([...(g.resolutions || []), ...initialRes]));
            if (!g.year && it.year) g.year = it.year;

            g.codecs = Array.from(new Set([...(g.codecs || []), ...initialCodecs]));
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
              new Set([...(g.externalSubtitleLangs || []), ...(it.externalSubtitleLangs || [])])
            );
            
            g.genres = Array.from(
              new Set([...collectGenreBadges(g), ...collectGenreBadges(it)])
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
      } else if (it.status === "wishlist" && matchKey) {
        wishlistCounts.set(matchKey, (wishlistCounts.get(matchKey) || 0) + 1);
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

  function renderTriageSummaryBar(
    items,
    isOwned,
    rawOwnedItems = items,
    counts = { shown: items.length, total: items.length }
  ) {
    const existing = document.getElementById("triageSummaryBar");
    if (!dom.libraryContainer?.parentNode) {
      existing?.remove();
      return;
    }

    let gapCount = 0;
    let upgradeCount = 0;

    if (isOwned) {
      for (const item of items) {
        if (item.type === "tv" && analyzeTvGaps(item).hasGaps) gapCount += 1;
        if (item.hasUpgrade || getMixedResolutions(item).length >= 2) upgradeCount += 1;
      }
    }

    const runtimeSource = isOwned ? rawOwnedItems : items;
    const totalRuntimeText = isOwned ? formatDuration(sumDurationSeconds(runtimeSource)) : "";

    const shown = Number(counts?.shown) || 0;
    const total = Number(counts?.total) || 0;
    const countText =
      shown === total
        ? `Showing ${shown} ${shown === 1 ? "title" : "titles"}`
        : `Showing ${shown} of ${total} ${total === 1 ? "title" : "titles"}`;

    const bar = existing || document.createElement("div");
    bar.id = "triageSummaryBar";
    bar.className = "triage-summary-bar";
    bar.replaceChildren();

    const parts = [];

    const countChip = document.createElement("span");
    countChip.className = "triage-chip triage-count";
    countChip.textContent = countText;
    parts.push(countChip);

    if (isOwned && gapCount > 0) {
      const gapBtn = document.createElement("button");
      gapBtn.type = "button";
      gapBtn.className = `triage-chip${state.onlyGaps ? " is-active" : ""}`;
      gapBtn.setAttribute("aria-pressed", String(Boolean(state.onlyGaps)));
      gapBtn.textContent = `${gapCount} ${gapCount === 1 ? "show" : "shows"} with missing seasons`;
      gapBtn.addEventListener("click", () => toggleQuickFilter("onlyGaps"));
      parts.push(gapBtn);
    }

    if (isOwned && upgradeCount > 0) {
      const upgBtn = document.createElement("button");
      upgBtn.type = "button";
      upgBtn.className = `triage-chip${state.onlyUpgrades ? " is-active" : ""}`;
      upgBtn.setAttribute("aria-pressed", String(Boolean(state.onlyUpgrades)));
      upgBtn.textContent = `${upgradeCount} upgrade ${upgradeCount === 1 ? "candidate" : "candidates"}`;
      upgBtn.addEventListener("click", () => toggleQuickFilter("onlyUpgrades"));
      parts.push(upgBtn);
    }

    if (isOwned && totalRuntimeText) {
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

  function getContainerExtension(rawPath = "") {
    const clean = String(rawPath || "").replace(/\\/g, "/").trim();
    if (!clean) return "";
    const base = clean.slice(clean.lastIndexOf("/") + 1);
    const match = base.match(/\.(mp4|mkv|avi|mov|wmv|flv|webm|m4v|mpg|mpeg|ts|m2ts|vob)$/i);
    return match ? match[1].toLowerCase() : "";
  }
  
  function render() {
    const ownedTotal = state.items.filter((i) => i.status === "owned").length;
    const wishlistTotal = state.items.filter((i) => i.status === "wishlist").length;

    dom.ownedCount.textContent = String(ownedTotal);
    dom.wishlistCount.textContent = String(wishlistTotal);
    syncGenreFilterOptions();
    
    const { items: displayedItems, ownedRawItems } = getDisplayedItems();
    const isOwned = state.activeTab === "owned";

    dom.tabOwned.classList.toggle("active", isOwned);
    dom.tabOwned.setAttribute("aria-selected", String(isOwned));
    dom.tabWishlist.classList.toggle("active", !isOwned);
    dom.tabWishlist.setAttribute("aria-selected", String(!isOwned));
    dom.undoDeleteBtn.classList.toggle("hidden", !state.lastDeleted);

    const activeCount = isOwned ? getActiveFilterCount() : 0;
    if (dom.openFiltersBtn) dom.openFiltersBtn.classList.toggle("hidden", !isOwned);
    if (dom.filterBadge) {
      dom.filterBadge.textContent = activeCount > 0 ? String(activeCount) : "";
      dom.filterBadge.classList.toggle("hidden", activeCount === 0);
    }

    const tabTotal = isOwned ? ownedTotal : wishlistTotal;
    renderTriageSummaryBar(displayedItems, isOwned, ownedRawItems, {
      shown: displayedItems.length,
      total: tabTotal
    });
    dom.libraryContainer.innerHTML = "";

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

      if (state.settings.simpleView) {
        card.classList.add("is-simple");
        card.appendChild(titleEl);
        dom.libraryContainer.appendChild(card);
        continue;
      }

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
          if (gapInfo.episodeGapSummary) gapBadge.title = gapInfo.episodeGapSummary;

          gapBadge.addEventListener("click", (e) => {
            e.stopPropagation();
            const existingNote = card.querySelector(".inline-gap-summary");
            if (existingNote) {
              existingNote.remove();
              return;
            }
            const note = document.createElement("div");
            note.className = "inline-gap-summary file-gap-note";
            note.textContent = gapInfo.episodeGapSummary || gapInfo.badgeText;
            card.insertBefore(note, card.querySelector(".card-actions") || null);
          });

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

      for (const codecLabel of collectCodecBadges(item)) {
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
      for (const audioLabel of collectAudioBadges(item)) {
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

      if (item.hasSubtitles) {
        const subBadge = document.createElement("span");
        subBadge.className = "badge badge-sub";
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

      for (const genreLabel of collectGenreBadges(item)) {
        const genreBadge = document.createElement("span");
        genreBadge.className = "badge badge-genre";
        genreBadge.textContent = genreLabel;
        badges.appendChild(genreBadge);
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

      let sharePicker = null;
      
      if (item.status === "wishlist") {
        const gotItBtn = document.createElement("button");
        gotItBtn.type = "button";
        gotItBtn.className = "btn btn-success";
        gotItBtn.textContent = "Got It";
        gotItBtn.addEventListener("click", () => moveWishlistToOwned(item.id));
        actions.appendChild(gotItBtn);
      
        const cleanTitle = stripExtension(item.title || "").trim();
        const queryText = [cleanTitle, item.year].filter(Boolean).join(" ").trim();

        if (queryText) {
          const encodedQuery = encodeURIComponent(queryText);
          const tmdbUrl = `https://www.themoviedb.org/search?language=en-US&query=${encodedQuery}`;
          const imdbUrl = `https://www.imdb.com/find/?q=${encodedQuery}`;
          const hmUrl = `https://v6.hindmovie.im/?s=${encodedQuery}`;
          const SHARE_ICON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
          const EXTERNAL_LINK_ICON_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
          
          const tmdbLink = document.createElement("a");
          tmdbLink.className = "btn btn-secondary btn-sm info-link info-link-tmdb";
          tmdbLink.href = tmdbUrl;
          tmdbLink.target = "_blank";
          tmdbLink.rel = "noopener noreferrer";
          tmdbLink.innerHTML = `TMDB ${EXTERNAL_LINK_ICON_SVG}`;
          //tmdbLink.textContent = "TMDB";
          tmdbLink.title = `Search TMDB for ${queryText}`;
          tmdbLink.addEventListener("click", (e) => e.stopPropagation());
          actions.appendChild(tmdbLink);

          const imdbLink = document.createElement("a");
          imdbLink.className = "btn btn-secondary btn-sm info-link info-link-imdb";
          imdbLink.href = imdbUrl;
          imdbLink.target = "_blank";
          imdbLink.rel = "noopener noreferrer";
          imdbLink.innerHTML = `IMDb ${EXTERNAL_LINK_ICON_SVG}`;
          //imdbLink.textContent = "IMDb";
          imdbLink.title = `Search IMDb for ${queryText}`;
          imdbLink.addEventListener("click", (e) => e.stopPropagation());
          actions.appendChild(imdbLink);
          
          const shareBtn = document.createElement("button");
          shareBtn.type = "button";
          shareBtn.className = "btn btn-secondary btn-sm share-toggle-btn";
          shareBtn.textContent = typeof navigator.share === "function" ? "Share" : "Copy Link";
          shareBtn.innerHTML = typeof navigator.share === "function" ? SHARE_ICON_SVG : "Copy";
          shareBtn.setAttribute(
            "aria-label",
            typeof navigator.share === "function" ? "Share or copy links" : "Copy link"
          );
          shareBtn.title = `Share or copy links for ${queryText}`;

          const picker = document.createElement("div");
          picker.className = "share-picker hidden";
          picker.addEventListener("click", (e) => e.stopPropagation());

          const copyToClipboard = async (url, triggerBtn) => {
            const flash = (label) => {
              const prev = triggerBtn.textContent;
              triggerBtn.textContent = label;
              triggerBtn.disabled = true;
              window.setTimeout(() => {
                triggerBtn.textContent = prev;
                triggerBtn.disabled = false;
              }, 1400);
            };

            try {
              if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
                flash("Copied!");
                return;
              }
            } catch {
              // Fall through to execCommand fallback
            }

            try {
              const ta = document.createElement("textarea");
              ta.value = url;
              ta.setAttribute("readonly", "");
              ta.style.position = "fixed";
              ta.style.opacity = "0";
              document.body.appendChild(ta);
              ta.select();
              const ok = document.execCommand("copy");
              document.body.removeChild(ta);
              flash(ok ? "Copied!" : "Failed");
            } catch {
              flash("Failed");
            }
          };

          const runAction = async (mode, url, label, triggerBtn) => {
            if (mode === "share" && typeof navigator.share === "function") {
              try {
                await navigator.share({ title: `${queryText} (${label})`, url });
                picker.classList.add("hidden");
                return;
              } catch (err) {
                if (err?.name === "AbortError") return;
              }
            }
            await copyToClipboard(url, triggerBtn);
          };

          const makeOption = (text, mode, url, sourceLabel) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "btn btn-secondary btn-sm";
            btn.textContent = text;
            btn.addEventListener("click", (e) => {
              e.stopPropagation();
              runAction(mode, url, sourceLabel, btn);
            });
            return btn;
          };

          if (typeof navigator.share === "function") {
            picker.appendChild(makeOption("Share TMDB", "share", tmdbUrl, "TMDB"));
            picker.appendChild(makeOption("Share IMDb", "share", imdbUrl, "IMDb"));
            picker.appendChild(makeOption("Share HindMovie", "share", hmUrl, "HindMovie"));
          }
          picker.appendChild(makeOption("Copy TMDB", "copy", tmdbUrl, "TMDB"));
          picker.appendChild(makeOption("Copy IMDb", "copy", imdbUrl, "IMDb"));
          picker.appendChild(makeOption("Copy HindMovie", "copy", hmUrl, "HindMovie"));

          shareBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            // Close any other open pickers on the screen first
            document.querySelectorAll(".share-picker:not(.hidden)").forEach((el) => {
              if (el !== picker) el.classList.add("hidden");
            });
            picker.classList.toggle("hidden");
          });

          actions.appendChild(shareBtn);
          sharePicker = picker;
        }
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

      if (typeof toggleItemGenre === "function") {
        const hasAnime = collectGenreBadges(item).some(
          (g) => g.toLowerCase() === "anime"
        );
        const animeBtn = document.createElement("button");
        animeBtn.type = "button";
        animeBtn.className = `btn btn-secondary btn-sm${hasAnime ? " is-active" : ""}`;
        animeBtn.setAttribute("aria-pressed", String(hasAnime));
        animeBtn.textContent = hasAnime ? "Anime ✓" : "+ Anime";
        animeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleItemGenre(item.id, "Anime");
        });
        actions.appendChild(animeBtn);
      }

      if (actions.childElementCount > 0) {
        card.appendChild(actions);
        if (sharePicker) card.appendChild(sharePicker);
      }

      const filePaths = collectNormalizedPaths(item);
      const ext = getContainerExtension(filePaths[0] || item.path || item.title || "");

      if (ext) {
        const extBadge = document.createElement("span");
        extBadge.className = "badge badge-format";
        extBadge.textContent = ext;
        extBadge.title = `Container: .${ext}`;
        badges.appendChild(extBadge);
      }
      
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
        const durationMap =
          item.fileDurations && typeof item.fileDurations === "object"
            ? item.fileDurations
            : null;
        const totalDurationSec = Number(item.durationSec) || 0;
        const fallbackSec =
          totalDurationSec > 0 && filePaths.length > 0
            ? totalDurationSec / filePaths.length
            : 0;

        for (const p of filePaths) {
          const li = document.createElement("li");
          const nameSpan = document.createElement("span");
          nameSpan.className = "file-path";
          nameSpan.textContent = p;
          li.appendChild(nameSpan);

          const meta = [];
          const res = detectResolution("", p);
          const codec = detectCodec("", p);
          const key = normalizePathKey(p);
          const bytes = sizeMap.get(key) || 0;
          if (res) meta.push(res);
          if (codec) meta.push(codec);
          if (bytes > 0) meta.push(formatFileSize(bytes));

          const mappedSec = durationMap ? Number(durationMap[key] ?? durationMap[p]) || 0 : 0;
          const effectiveSec = mappedSec > 0 ? mappedSec : fallbackSec;
          const bitrate = bytes > 0 && effectiveSec > 0 ? formatBitrate(bytes, effectiveSec) : "";
          if (bitrate) {
            meta.push(mappedSec > 0 ? bitrate : `~${bitrate}`);
          }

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

  return {
    getDisplayedItems,
    renderTriageSummaryBar,
    syncGenreFilterOptions,
    render
  };
}


  