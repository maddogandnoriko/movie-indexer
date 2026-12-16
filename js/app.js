(() => {
  "use strict";

  const APP_VERSION = "v1.3.0";
  const STORAGE_KEY = "savedMediaLibrary";
  const SETTINGS_KEY = "mediaIndexerSettings";
  const VIDEO_EXT_RE = /\.(mp4|mkv|avi|mov|wmv|flv|webm|m4v|mpg|mpeg|ts)$/i;
  const BACKUP_KEY = "mediaIndexerLastBackup";
  
  const DEFAULT_SETTINGS = {
    showDelete: true,
    simpleView: false,
    groupTv: true,
    stripExt: true
  };

  let state = {
    items: [],
    activeTab: "owned", // "owned" | "wishlist"
    typeFilter: "all",  // "all" | "movie" | "tv"
    searchQuery: "",
    onlyNeedsRename: false,
    onlyDuplicates: false,
    lastDeleted: null,
    settings: { ...DEFAULT_SETTINGS }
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
      "ownedFilters",
      "filterNeedsRename",
      "filterDuplicates",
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
      "settingShowDelete",
      "settingSimpleView",
      "settingGroupTv",
      "settingStripExt",
      "backupStatusBadge",
      "downloadCsvBtn",
      "typeFilterBar",
      "appVersionLabel",
      "clearListBtn",
      "editResolution",
      "editSize",
    ];

    for (const id of ids) {
      dom[id] = document.getElementById(id);
    }
  }

  function makeId() {
    return "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  }

  function loadState() {
    try {
      const rawItems = localStorage.getItem(STORAGE_KEY);
      if (rawItems) {
        const parsed = JSON.parse(rawItems);
        if (Array.isArray(parsed)) {
          state.items = parsed.map((item) => {
            const seasons = Array.isArray(item.seasons)
              ? item.seasons
              : parseSeasonInput(item.seasons || "");
            const episodes = Number(item.episodes) > 0 ? Number(item.episodes) : 0;
            const type = detectMediaType(item.title, item.path, seasons, episodes, item.type);
            const resolution = item.resolution || detectResolution(item.title, item.path);
            const sizeBytes = Number(item.sizeBytes) > 0 ? Number(item.sizeBytes) : 0;
            
            return {
              id: item.id || makeId(),
              status: item.status === "wishlist" ? "wishlist" : "owned",
              type,
              title: String(item.title || "").trim(),
              year: item.year ? String(item.year).trim() : "",
              seasons,
              episodes,
              path: item.path ? String(item.path) : "",
              resolution,
              sizeBytes,
              needsRename: Boolean(item.needsRename)
            };
          });
        }
      }
    } catch (err) {
      console.error("Failed to load library:", err);
    }

    try {
      const rawSettings = localStorage.getItem(SETTINGS_KEY);
      if (rawSettings) {
        state.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) };
      }
    } catch (err) {
      console.error("Failed to load settings:", err);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.items));
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (err) {
      console.error("Failed to save state:", err);
    }
  }

  function stripExtension(name) {
    return name.replace(VIDEO_EXT_RE, "");
  }

  function extractAndStripYear(title, explicitYear = "") {
    let cleanTitle = String(title || "").trim();
    let year = String(explicitYear || "").trim();
  
    if (!year) {
      const match = cleanTitle.match(/\s*\(?\b((?:19|20)\d{2})\b\)?\s*$/);
      if (match) {
        year = match[1];
        cleanTitle = cleanTitle.slice(0, match.index).trim();
      }
    } else {
      const escapedYear = year.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      cleanTitle = cleanTitle
        .replace(new RegExp(`\\s*\\(?\\b${escapedYear}\\b\\)?\\s*$`), "")
        .trim();
    }
  
    return {
      title: cleanTitle || String(title || "").trim(),
      year
    };
  }
  
  function normalizeTitleForKey(title) {
    let clean = stripExtension(String(title || ""))
      .replace(/\(\b(19|20)\d{2}\b\)/g, " ")
      .replace(/\bS\d{1,2}E\d{1,2}\b/gi, " ")
      .replace(/\b\d{1,2}x\d{1,2}\b/gi, " ")
      .replace(/\bE\d{1,2}\b/gi, " ")
      .replace(/[,_\-.]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  
    const trailingMatch = clean.match(/^(.*?),\s*(the|a|an)$/i);
    if (trailingMatch) {
      clean = `${trailingMatch[2]} ${trailingMatch[1]}`.trim();
    }
  
    return clean.toLowerCase();
  }
  
  function sortKeyTitle(title) {
    return String(title || "")
      .trim()
      .replace(/^(the|a|an)\s+/i, "")
      .toLowerCase();
  }

  function parseSeasonInput(input) {
    if (Array.isArray(input)) {
      return input.map(Number).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
    }
    const nums = new Set();
    const parts = String(input || "").split(",");
    for (const part of parts) {
      const trimmed = part.trim();
      const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        const start = Number(rangeMatch[1]);
        const end = Number(rangeMatch[2]);
        if (start > 0 && end >= start && end - start <= 100) {
          for (let s = start; s <= end; s++) nums.add(s);
        }
      } else if (/^\d+$/.test(trimmed)) {
        const n = Number(trimmed);
        if (n > 0) nums.add(n);
      }
    }
    return Array.from(nums).sort((a, b) => a - b);
  }

  function formatSeasonRange(seasons) {
    const list = Array.isArray(seasons) ? [...seasons].sort((a, b) => a - b) : [];
    if (!list.length) return "";
    const ranges = [];
    let start = list[0];
    let prev = list[0];

    for (let i = 1; i <= list.length; i++) {
      const curr = list[i];
      if (curr === prev + 1) {
        prev = curr;
      } else {
        ranges.push(start === prev ? `S${start}` : `S${start}-S${prev}`);
        start = curr;
        prev = curr;
      }
    }
    return ranges.join(", ");
  }

  function parseMediaName(rawName, relativePath = "", sizeBytes = 0) {
    const cleanedBase = stripExtension(rawName).replace(/[_]+/g, " ").trim();
    const yearMatch = cleanedBase.match(/\(?\b((?:19|20)\d{2})\b\)?/);
    const year = yearMatch ? yearMatch[1] : "";

    const sxeMatch = cleanedBase.match(/^(.*?)[.\s\-_]+S(\d{1,2})E(\d{1,2})/i);
    const xMatch = cleanedBase.match(/^(.*?)[.\s\-_]+(\d{1,2})x(\d{1,2})/i);
    const orphanEpMatch = cleanedBase.match(/^(.*?)\s*-\s*E(\d{1,2})\b/i);

    const resolvedPath = relativePath || rawName;
    const resolution = detectResolution(rawName, resolvedPath);
    const cleanSize = Number(sizeBytes) > 0 ? Number(sizeBytes) : 0;

    if (sxeMatch || xMatch) {
      const match = sxeMatch || xMatch;
      const showTitle = match[1].replace(/[._-]+/g, " ").trim() || cleanedBase;
      const seasonNum = Number(match[2]);
      return {
        id: makeId(),
        status: "owned",
        type: "tv",
        title: showTitle,
        year,
        seasons: seasonNum > 0 ? [seasonNum] : [],
        episodes: 1,
        path: resolvedPath,
        resolution,
        sizeBytes: cleanSize,
        needsRename: false
      };
    }

    if (orphanEpMatch) {
      const showTitle = orphanEpMatch[1].replace(/[._-]+/g, " ").trim() || cleanedBase;
      return {
        id: makeId(),
        status: "owned",
        type: "tv",
        title: showTitle,
        year,
        seasons: [],
        episodes: 1,
        path: resolvedPath,
        resolution,
        sizeBytes: cleanSize,
        needsRename: true
      };
    }

    const movieTitle = cleanedBase
      .replace(/\(?\b(?:19|20)\d{2}\b\)?/g, "")
      .replace(/\s{2,}/g, " ")
      .trim() || cleanedBase;

    return {
      id: makeId(),
      status: "owned",
      type: "movie",
      title: movieTitle,
      year,
      seasons: [],
      episodes: 0,
      path: resolvedPath,
      resolution,
      sizeBytes: cleanSize,
      needsRename: false
    };
  }
  
  function mergeOrAddEntry(incoming) {
    if (incoming.type === "tv" && incoming.status === "owned") {
      const key = normalizeTitleForKey(incoming.title);
      const existingTv = state.items.find(
        (it) => it.status === "owned" && it.type === "tv" && normalizeTitleForKey(it.title) === key
      );

      if (existingTv) {
        const existingRes = Array.isArray(existingTv.resolutions)
          ? existingTv.resolutions
          : existingTv.resolution
            ? [existingTv.resolution]
            : [];
        const incomingRes = Array.isArray(incoming.resolutions)
          ? incoming.resolutions
          : incoming.resolution
            ? [incoming.resolution]
            : [];
        const mergedRes = Array.from(new Set([...existingRes, ...incomingRes].filter(Boolean)));
        existingTv.resolutions = mergedRes;
        if (!existingTv.resolution && mergedRes.length > 0) {
          existingTv.resolution = mergedRes[0];
        }
        existingTv.sizeBytes = (Number(existingTv.sizeBytes) || 0) + (Number(incoming.sizeBytes) || 0);
        



      
        const mergedSeasons = new Set([...(existingTv.seasons || []), ...(incoming.seasons || [])]);
        existingTv.seasons = Array.from(mergedSeasons).sort((a, b) => a - b);
        existingTv.episodes = (Number(existingTv.episodes) || 0) + (Number(incoming.episodes) || 1);
        if (!existingTv.year && incoming.year) existingTv.year = incoming.year;
        if (incoming.needsRename) existingTv.needsRename = true;
        return existingTv;
      }
    }

    state.items.push(incoming);
    return incoming;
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

    saveState();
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

    saveState();
    render();
  }

  function deleteItem(itemId) {
    const idx = state.items.findIndex((it) => it.id === itemId);
    if (idx === -1) return;
    const [removed] = state.items.splice(idx, 1);
    state.lastDeleted = { item: removed, index: idx };
    saveState();
    render();
  }

  function undoDelete() {
    if (!state.lastDeleted) return;
    const { item, index } = state.lastDeleted;
    const insertAt = Math.min(Math.max(0, index), state.items.length);
    state.items.splice(insertAt, 0, item);
    state.lastDeleted = null;
    saveState();
    render();
  }

  function getDuplicateKeys(items) {
    const counts = new Map();
    for (const item of items) {
      const k = `${item.type}:${normalizeTitleForKey(item.title)}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const dups = new Set();
    for (const [k, count] of counts.entries()) {
      if (count > 1) dups.add(k);
    }
    return dups;
  }

  function getDisplayedItems() {
    const tabItems = state.items.filter((it) => it.status === state.activeTab);
    const dupKeys = getDuplicateKeys(tabItems);
    const q = state.searchQuery.trim().toLowerCase();

    let filtered = tabItems.filter((it) => {
      if (state.typeFilter !== "all" && it.type !== state.typeFilter) {
        return false;
      }
      
      if (q) {
        const hay = `${it.title} ${it.year} ${it.path} ${formatSeasonRange(it.seasons)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (state.activeTab === "owned") {
        if (state.onlyNeedsRename && !it.needsRename) return false;
        if (state.onlyDuplicates && !dupKeys.has(`${it.type}:${normalizeTitleForKey(it.title)}`)) {
          return false;
        }
      }

      return true;
    });

    if (state.activeTab === "owned" && state.settings.groupTv) {




      
      
      
      
      
      
      
      const groupedMap = new Map();
      const nonGrouped = [];

      for (const it of filtered) {
        if (it.type === "tv" && !it.needsRename) {
          const key = `tv:${normalizeTitleForKey(it.title)}`;
          
          const initialRes = it.resolution ? [it.resolution] : [];
          if (!groupedMap.has(key)) {
            groupedMap.set(key, {
              ...it,
              seasons: [...(it.seasons || [])],
              episodes: Number(it.episodes) || 0,
              sizeBytes: Number(it.sizeBytes) || 0,
              resolutions: [...initialRes]
            });
          } else {
            const g = groupedMap.get(key);
            const sSet = new Set([...g.seasons, ...(it.seasons || [])]);
            g.seasons = Array.from(sSet).sort((a, b) => a - b);
            g.episodes += Number(it.episodes) || 0;
            g.sizeBytes = (Number(g.sizeBytes) || 0) + (Number(it.sizeBytes) || 0);
            const rSet = new Set([...(g.resolutions || []), ...initialRes]);
            g.resolutions = Array.from(rSet);
            if (!g.year && it.year) g.year = it.year;
          }
        } else {
          nonGrouped.push(it);
        }
      }

      filtered = [...groupedMap.values(), ...nonGrouped];
    }

    filtered.sort((a, b) => sortKeyTitle(a.title).localeCompare(sortKeyTitle(b.title)));

    return filtered.map((it) => ({
      ...it,
      isDuplicate: dupKeys.has(`${it.type}:${normalizeTitleForKey(it.title)}`)
    }));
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

    const isOwned = state.activeTab === "owned";
    dom.tabOwned.classList.toggle("active", isOwned);
    dom.tabOwned.setAttribute("aria-selected", String(isOwned));
    dom.tabWishlist.classList.toggle("active", !isOwned);
    dom.tabWishlist.setAttribute("aria-selected", String(!isOwned));

    dom.ownedFilters.classList.toggle("hidden", !isOwned);
    dom.undoDeleteBtn.classList.toggle("hidden", !state.lastDeleted);

    const items = getDisplayedItems();
    dom.libraryContainer.innerHTML = "";

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = isOwned
        ? "No owned movies or shows match your current filter."
        : "Your wishlist is empty. Add titles you are looking for!";
      dom.libraryContainer.appendChild(empty);
      return;
    }

    let currentLetter = "";
    for (const item of items) {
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

      if (item.type === "tv") {
        const tvBadge = document.createElement("span");
        tvBadge.className = "badge badge-tv";
        const rangeText = formatSeasonRange(item.seasons);
        const epText = item.episodes > 0 ? `${item.episodes} ep` : "";
        tvBadge.textContent = ["TV", rangeText, epText].filter(Boolean).join(" · ");
        badges.appendChild(tvBadge);
      }

      if (item.needsRename) {
        const renameBadge = document.createElement("span");
        renameBadge.className = "badge badge-rename";
        renameBadge.textContent = "Needs Rename";
        badges.appendChild(renameBadge);
      }

      if (item.isDuplicate) {
        const dupBadge = document.createElement("span");
        dupBadge.className = "badge badge-dup";
        dupBadge.textContent = "Duplicate";
        badges.appendChild(dupBadge);
      }

      const resTag = item.resolution || detectResolution(item.title, item.path);
      const badgesToShow =
        Array.isArray(item.resolutions) && item.resolutions.length > 0
          ? item.resolutions
          : resTag
            ? [resTag]
            : [];
      
      for (const badgeLabel of badgesToShow) {
        const resBadge = document.createElement("span");
        resBadge.className = "badge badge-res";
        resBadge.textContent = badgeLabel;
        badges.appendChild(resBadge);
      }

      top.appendChild(titleEl);
      top.appendChild(badges);
      card.appendChild(top);

      if (!state.settings.simpleView && item.path) {
        const pathEl = document.createElement("div");
        pathEl.className = "card-path";
        pathEl.textContent = state.settings.stripExt ? stripExtension(item.path) : item.path;
        card.appendChild(pathEl);
      }

      if (!state.settings.simpleView) {
        const detailParts = [];
        if (resTag) detailParts.push(resTag);
        const sizeText = formatFileSize(item.sizeBytes);
        if (sizeText) detailParts.push(sizeText);
        /*if (item.path) {
          detailParts.push(state.settings.stripExt ? stripExtension(item.path) : item.path);
        }*/

        if (!state.settings.simpleView) {
          const detailParts = [];
          if (resTag) detailParts.push(resTag);
          const sizeText = formatFileSize(item.sizeBytes);
          if (sizeText) detailParts.push(sizeText);
  
          if (detailParts.length > 0) {
            const detailsEl = document.createElement("div");
            detailsEl.className = "card-details";
  
            const labelSpan = document.createElement("span");
            labelSpan.className = "details-label";
            labelSpan.textContent = "Details: ";
  
            detailsEl.appendChild(labelSpan);
            detailsEl.appendChild(document.createTextNode(detailParts.join(" · ")));
            card.appendChild(detailsEl);
          }
        }
    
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

      if (actions.childElementCount > 0) {
        card.appendChild(actions);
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
    } else {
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
    }

    toggleTvFields();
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
      }
    } else {
      mergeOrAddEntry({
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
        needsRename: false
      });
    }

    state.activeTab = status;
    saveState();
    closeEditModal();
    render();
  }

  function openSettingsModal() {
    dom.settingShowDelete.checked = Boolean(state.settings.showDelete);
    dom.settingSimpleView.checked = Boolean(state.settings.simpleView);
    dom.settingGroupTv.checked = Boolean(state.settings.groupTv);
    dom.settingStripExt.checked = Boolean(state.settings.stripExt);
    if (dom.appVersionLabel) {
      dom.appVersionLabel.textContent = `Version ${APP_VERSION}`;
    }
    updateBackupBadge();
    loadServiceWorkerVersion();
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
    saveState();
    closeSettingsModal();
    render();
  }

  function updateBackupBadge() {
    if (!dom.backupStatusBadge) return;
    const rawTs = localStorage.getItem(BACKUP_KEY);
    dom.backupStatusBadge.classList.remove("ok", "stale");
  
    if (!rawTs) {
      dom.backupStatusBadge.textContent = "Last backed up: Never";
      if (state.items.length > 0) {
        dom.backupStatusBadge.classList.add("stale");
      }
      return;
    }
  
    const ts = Number(rawTs);
    if (!Number.isFinite(ts) || ts <= 0) {
      dom.backupStatusBadge.textContent = "Last backed up: Never";
      return;
    }
  
    const elapsedMs = Math.max(0, Date.now() - ts);
    const days = Math.floor(elapsedMs / (1000 * 60 * 60 * 24));
  
    if (days === 0) {
      dom.backupStatusBadge.textContent = "Last backed up: Today";
      dom.backupStatusBadge.classList.add("ok");
    } else if (days === 1) {
      dom.backupStatusBadge.textContent = "Last backed up: 1 day ago";
      dom.backupStatusBadge.classList.add("ok");
    } else {
      dom.backupStatusBadge.textContent = `Last backed up: ${days} days ago`;
      dom.backupStatusBadge.classList.add(days >= 14 ? "stale" : "ok");
    }
  }
  
  function csvEscape(value) {
    const str = String(value ?? "");
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }
  
  function exportLibraryCsv() {
    const headers = [
      "Title",
      "Year",
      "Type",
      "Status",
      "Seasons",
      "Episodes",
      "Path",
      "NeedsRename",
      "Resolution",
      "SizeBytes"
    ];
  
    const rows = [headers.join(",")];
  
    for (const item of state.items) {
      rows.push(
        [
          item.title,
          item.year,
          item.type,
          item.status,
          formatSeasonRange(item.seasons || []),
          item.episodes || 0,
          item.path,
          item.needsRename ? "Yes" : "No",
          item.resolution,
          item.sizeBytes
        ]
          .map(csvEscape)
          .join(",")
      );
    }
  
    const csvContent = "\uFEFF" + rows.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
  
    const dateStamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement("a");
    link.href = url;
    link.download = `movie-tv-library-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  
    try {
      localStorage.setItem(BACKUP_KEY, String(Date.now()));
    } catch (err) {
      console.error("Failed to save backup timestamp:", err);
    }
    updateBackupBadge();
  }
    
function splitCsvRow(line) {
    const cells = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const next = line[i + 1];

      if (ch === '"' && inQuotes && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }

    cells.push(current.trim());
    return cells;
  }

  async function processFileList(files) {
    let sawWishlist = false;
    let sawOwned = false;

    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".txt") || lower.endsWith(".csv")) {
        const text = await file.text();
        const result = parseTextOrCsvList(text);
        if (result.hasWishlist) sawWishlist = true;
        if (result.hasOwned) sawOwned = true;
      } else if (VIDEO_EXT_RE.test(lower) || file.type.startsWith("video/")) {
        const rel = file.webkitRelativePath || file.name;
        const parsed = parseMediaName(file.name, rel, file.size);
        mergeOrAddEntry(parsed);
        sawOwned = true;
      }
    }

    if (sawWishlist && !sawOwned) {
      state.activeTab = "wishlist";
    } else if (sawOwned) {
      state.activeTab = "owned";
    }

    saveState();
    render();
  }
  
  async function walkDirectoryHandle(dirHandle, prefix = "") {
    for await (const [name, handle] of dirHandle.entries()) {
      const relPath = prefix ? `${prefix}/${name}` : name;
      if (handle.kind === "file") {
        if (VIDEO_EXT_RE.test(name)) {
          const fileData = await handle.getFile();
          mergeOrAddEntry(parseMediaName(name, relPath, fileData.size));
        }
      } else if (handle.kind === "directory") {
        await walkDirectoryHandle(handle, relPath);
      }

      if (handle.kind === "file") {
        if (VIDEO_EXT_RE.test(name)) {
        }
      }
    }
  }

  async function handleScanFolder() {
    if (typeof window.showDirectoryPicker === "function") {
      try {
        const dirHandle = await window.showDirectoryPicker();
        await walkDirectoryHandle(dirHandle);
        state.activeTab = "owned";
        saveState();
        render();
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }

    // Fallback to folder file input if showDirectoryPicker is unsupported on device/browser
    const fallbackInput = document.createElement("input");
    fallbackInput.type = "file";
    fallbackInput.webkitdirectory = true;
    fallbackInput.multiple = true;
    fallbackInput.addEventListener("change", async () => {
      if (fallbackInput.files && fallbackInput.files.length > 0) {
        await processFileList(Array.from(fallbackInput.files));
      }
    });
    fallbackInput.click();
  }

  function bindEvents() {
    dom.openAddBtn.addEventListener("click", () => openEditModal(null));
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

    dom.filterNeedsRename.addEventListener("change", (e) => {
      state.onlyNeedsRename = Boolean(e.target.checked);
      render();
    });

    dom.filterDuplicates.addEventListener("change", (e) => {
      state.onlyDuplicates = Boolean(e.target.checked);
      render();
    });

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
    dom.saveSettingsBtn.addEventListener("click", saveSettingsModal);

    dom.editModal.addEventListener("click", (e) => {
      if (e.target === dom.editModal) closeEditModal();
    });
    dom.settingsModal.addEventListener("click", (e) => {
      if (e.target === dom.settingsModal) closeSettingsModal();
    });

    dom.downloadCsvBtn.addEventListener("click", exportLibraryCsv);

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
    
    window.addEventListener("resize", syncLayoutOffsets);
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./service-worker.js").catch((err) => {
          console.error("Service worker registration failed:", err);
        });
      });
    }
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

  let resolvedAppVersion = "v1.3.0";

  async function loadServiceWorkerVersion() {
    try {
      const res = await fetch("./service-worker.js", { cache: "no-store" });
      if (!res.ok) return;
      const source = await res.text();
      const match = source.match(/const\s+APP_VERSION\s*=\s*["'`]([^"'`]+)["'`]/);
      if (match && match[1]) {
        resolvedAppVersion = match[1].trim();
        if (dom.appVersionLabel) {
          dom.appVersionLabel.textContent = `Version ${resolvedAppVersion}`;
        }
      }
    } catch (err) {
      console.warn("Could not read version from service-worker.js:", err);
    }
  }

  function parseTextOrCsvList(text) {
    const cleanText = String(text || "").replace(/^\uFEFF/, "");
    const lines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { hasWishlist: false, hasOwned: false };
  
    const firstCells = splitCsvRow(lines[0]).map((c) => c.toLowerCase());

    const hasStructuredColumns =
    firstCells[0] === "title" &&
    (
      firstCells.includes("type") ||
      firstCells.includes("status") ||
      firstCells.includes("year") ||
      firstCells.includes("seasons") ||
      firstCells.includes("episode count") ||
      firstCells.includes("episodes") ||
      firstCells.includes("folder") ||
      firstCells.includes("path") ||
      firstCells.includes("resolution") ||
      firstCells.includes("sizebytes")
    );
    
    let hasWishlist = false;
    let hasOwned = false;
  
    if (hasStructuredColumns) {
      const colIndex = {};
      firstCells.forEach((name, idx) => {
        colIndex[name] = idx;
      });
  
      const epIdx =
        colIndex["episode count"] !== undefined ? colIndex["episode count"] : colIndex.episodes;
      const pathIdx =
        colIndex.folder !== undefined ? colIndex.folder : colIndex.path;

      for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvRow(lines[i]);
        const rawTitle = (cols[colIndex.title] ?? "").trim();
        if (!rawTitle) continue;
  
        const rawStatus =
          colIndex.status !== undefined
            ? String(cols[colIndex.status] ?? "owned").trim().toLowerCase()
            : "owned";
        const status = rawStatus === "wishlist" ? "wishlist" : "owned";
  
        const rawType =
          colIndex.type !== undefined ? String(cols[colIndex.type] ?? "").trim().toLowerCase() : "";
        const needsRenameFromType = rawType === "needs rename";
  
        const rawSeasons = colIndex.seasons !== undefined ? cols[colIndex.seasons] : "";
        const parsedSeasons = parseSeasonInput(rawSeasons);
        const rawEpisodes = epIdx !== undefined ? Number(cols[epIdx]) : 0;
        const episodes =
          Number.isFinite(rawEpisodes) && rawEpisodes > 0 ? Math.floor(rawEpisodes) : 0;
  
        const rawYear =
          colIndex.year !== undefined ? String(cols[colIndex.year] ?? "").trim() : "";
        const extracted = extractAndStripYear(rawTitle, rawYear);
        const title = extracted.title;
        const year = extracted.year;
  
        const path =
          pathIdx !== undefined && String(cols[pathIdx] ?? "").trim()
            ? String(cols[pathIdx]).trim()
            : title;
  
        const type = detectMediaType(title, path, parsedSeasons, episodes, rawType);
  
        const rawRename =
          colIndex.needsrename !== undefined
            ? String(cols[colIndex.needsrename] ?? "").trim().toLowerCase()
            : "";
        const needsRename =
          needsRenameFromType ||
          rawRename === "yes" ||
          rawRename === "true" ||
          rawRename === "1";

        const resolution =
        colIndex.resolution !== undefined && String(cols[colIndex.resolution] ?? "").trim()
          ? String(cols[colIndex.resolution]).trim()
          : detectResolution(title, path);
      
        const rawSizeBytes =
          colIndex.sizebytes !== undefined ? Number(cols[colIndex.sizebytes]) : 0;
        const sizeBytes =
          Number.isFinite(rawSizeBytes) && rawSizeBytes > 0 ? Math.floor(rawSizeBytes) : 0;

        const entry = {
          id: makeId(),
          status,
          type,
          title,
          year,
          seasons: type === "tv" ? parsedSeasons : [],
          episodes: type === "tv" ? episodes : 0,
          path,
          needsRename,
          resolution,
          sizeBytes
        };
  
        if (status === "wishlist") {
          hasWishlist = true;
          state.items.push(entry);
        } else {
          hasOwned = true;
          mergeOrAddEntry(entry);
        }
      }
  
      return { hasWishlist, hasOwned };
    }
  
    for (const line of lines) {
      const firstCol = splitCsvRow(line)[0].replace(/^["']|["']$/g, "").trim();
      if (!firstCol || /^title$/i.test(firstCol)) continue;
      const parsed = parseMediaName(firstCol, firstCol);
      mergeOrAddEntry(parsed);
      hasOwned = true;
    }
  
    return { hasWishlist, hasOwned };
  }
    
  function clearCurrentTabList() {
    const label = state.activeTab === "wishlist" ? "Wishlist" : "Owned Library";
    const confirmed = window.confirm(`Clear all items in ${label}? Export a .CSV first if you want a backup.`);
    if (!confirmed) return;
  
    state.items = state.items.filter((item) => item.status !== state.activeTab);
    state.lastDeleted = null;
    saveState();
    render();
  }
    
  function detectMediaType(title = "", path = "", seasons = [], episodes = 0, explicitType = "") {
    const normType = String(explicitType || "").trim().toLowerCase();
    if (normType === "tv" || normType === "tv series" || normType === "series") {
      return "tv";
    }
    if (Array.isArray(seasons) && seasons.length > 0) {
      return "tv";
    }
    if (Number(episodes) > 1) {
      return "tv";
    }
  
    const combined = `${title} ${path}`;
    if (/\bS\d{1,2}(?:E\d{1,2})?\b|\b\d{1,2}x\d{1,2}\b|\bSeason\s*\d+\b/i.test(combined)) {
      return "tv";
    }
    return "movie";
  }

  function detectResolution(title = "", path = "") {
  const combined = `${title} ${path}`;
  if (/\b(?:2160p|4k|uhd)\b/i.test(combined)) return "4K";
  if (/\b(?:1080p|1080i|720p|fhd|full\s*hd|hd)\b/i.test(combined)) return "HD";
  if (/\b(?:480p|576p|360p|sd|dvd|dvdrip|cam|ts|hdcam)\b/i.test(combined)) return "SD";
  return "";
}

  function formatFileSize(bytes) {
    const num = Number(bytes);
    if (!Number.isFinite(num) || num <= 0) return "";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = num;
    let unitIdx = 0;
    while (value >= 1024 && unitIdx < units.length - 1) {
      value /= 1024;
      unitIdx++;
    }
    if (unitIdx === 0) return `${Math.round(value)} ${units[unitIdx]}`;
    return value < 10 ? `${value.toFixed(1)} ${units[unitIdx]}` : `${Math.round(value)} ${units[unitIdx]}`;
  }

  function parseSizeInput(input) {
    const raw = String(input ?? "").trim();
    if (!raw) return 0;

    const match = raw.match(/^([\d.]+)\s*(b|kb|mb|gb|tb)?$/i);
    if (!match) return 0;

    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) return 0;

    const unit = (match[2] || "b").toLowerCase();
    const multipliers = {
      b: 1,
      kb: 1024,
      mb: 1024 ** 2,
      gb: 1024 ** 3,
      tb: 1024 ** 4
    };

    return Math.round(value * (multipliers[unit] || 1));
  }
  
  document.addEventListener("DOMContentLoaded", () => {
    cacheDom();
    loadState();
    renderAzBar();
    bindEvents();
    render();
    registerServiceWorker();
  });
})();


