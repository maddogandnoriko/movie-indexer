import {
  parseSeasonInput,
  formatSeasonRange,
  mergeMediaEntry,
  detectResolution,
  formatFileSize,
  parseSizeInput,
  findWishlistMatches,
  detectCodec
} from "./media.js";

import { saveLibraryState } from "./storage.js";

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

export function createEditModal({
  state,
  dom,
  makeId,
  render,
  populateGenreSelect
}) {
  function toggleTvFields() {
    const isTv = dom.editType.value === "tv";
    dom.tvFields.classList.toggle("hidden", !isTv);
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
  
  function openEditModal(existingItem = null) {
    bindGenreControls();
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
      dom.editCodec.value = existingItem.codec || detectCodec(existingItem.title, existingItem.path) || "";
      dom.editAudio.value = existingItem.audio || "";
      
      draftGenres = Array.isArray(existingItem.genres)
        ? normalizeTagList(existingItem.genres)
        : [];
      const primaryGenre = draftGenres[0] || "";
      if (typeof populateGenreSelect === "function") {
        populateGenreSelect(dom.editGenre, primaryGenre);
      } else if (dom.editGenre) {
        dom.editGenre.value = primaryGenre;
      }
      if (dom.editCustomGenre) dom.editCustomGenre.value = "";
      renderGenreChips();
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
      dom.editCodec.value = "";
      dom.editAudio.value = "";

      draftGenres = [];
      if (typeof populateGenreSelect === "function") {
        populateGenreSelect(dom.editGenre, "");
      } else if (dom.editGenre) {
        dom.editGenre.value = "";
      }
      if (dom.editCustomGenre) dom.editCustomGenre.value = "";
      renderGenreChips();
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
    const selectedGenre = String(dom.editGenre?.value || "").trim();
    const customRaw = String(dom.editCustomGenre?.value || "").trim();
    const customGenres = customRaw ? customRaw.split(/[|;,]+/) : [];
    const finalGenres = normalizeTagList([
      ...draftGenres,
      ...(selectedGenre ? [selectedGenre] : []),
      ...customGenres
    ]);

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

        // Preserve probed/existing subtitle & rename flags on edits
        item.hasSubtitles = Boolean(item.hasSubtitles);
        item.needsRename = Boolean(item.needsRename);



item.genres = finalGenres;
        

        
        const existingGenres = Array.isArray(item.genres) ? [...item.genres] : [];
        const seen = new Map();

        if (customGenres.length > 0) {
          for (const g of [...existingGenres, ...customGenres]) {
            const clean = String(g || "").trim().replace(/\s+/g, " ");
            if (!clean) continue;
            const key = clean.toLowerCase();
            if (!seen.has(key)) seen.set(key, key === "anime" ? "Anime" : clean);
          }
          if (selectedGenre) {
            const clean = selectedGenre.trim().replace(/\s+/g, " ");
            const key = clean.toLowerCase();
            const label = key === "anime" ? "Anime" : clean;
            const rest = Array.from(seen.entries()).filter(([k]) => k !== key);
            item.genres = [label, ...rest.map(([, v]) => v)];
          } else {
            item.genres = Array.from(seen.values());
          }
        } else if (selectedGenre) {
          const clean = selectedGenre.trim().replace(/\s+/g, " ");
          const key = clean.toLowerCase();
          const label = key === "anime" ? "Anime" : clean;
          const rest = existingGenres.filter((g) => String(g).toLowerCase() !== key);
          item.genres = [label, ...rest];
        } else {
          item.genres = [];
        }


        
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
        genres: Array.from(
          new Map(
            [...(selectedGenre ? [selectedGenre] : []), ...customGenres]
              .map((g) => String(g || "").trim().replace(/\s+/g, " "))
              .filter(Boolean)
              .map((g) => [g.toLowerCase(), g.toLowerCase() === "anime" ? "Anime" : g])
          ).values()
        ),
        genres: finalGenres,
        needsRename: false
      });
    }

    state.activeTab = status;
    saveLibraryState(state.items, state.settings);
    closeEditModal();
    render();
  }

  let draftGenres = [];
  let genreControlsBound = false;

  function normalizeTagList(rawList) {
    const seen = new Map();
    for (const g of rawList || []) {
      const clean = String(g || "").trim().replace(/\s+/g, " ");
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, key === "anime" ? "Anime" : clean);
      }
    }
    return Array.from(seen.values());
  }

  function renderGenreChips() {
    const container = dom.editGenreChips;
    if (!container) return;

    container.replaceChildren();
    if (!draftGenres.length) {
      const empty = document.createElement("span");
      empty.className = "muted-note";
      empty.textContent = "No genre tags";
      container.appendChild(empty);
      return;
    }

    for (const genre of draftGenres) {
      const chip = document.createElement("span");
      chip.className = "genre-chip";

      const label = document.createElement("span");
      label.textContent = genre;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "genre-chip-remove";
      removeBtn.textContent = "×";
      removeBtn.setAttribute("aria-label", `Remove ${genre}`);
      removeBtn.addEventListener("click", () => {
        draftGenres = draftGenres.filter((g) => g.toLowerCase() !== genre.toLowerCase());
        renderGenreChips();
      });

      chip.appendChild(label);
      chip.appendChild(removeBtn);
      container.appendChild(chip);
    }
  }

  function bindGenreControls() {
    if (genreControlsBound) return;
    genreControlsBound = true;

    dom.clearGenresBtn?.addEventListener("click", () => {
      draftGenres = [];
      if (dom.editGenre) dom.editGenre.value = "";
      if (dom.editCustomGenre) dom.editCustomGenre.value = "";
      renderGenreChips();
    });

    dom.editGenre?.addEventListener("change", () => {
      const picked = String(dom.editGenre.value || "").trim();
      if (!picked) return;
      draftGenres = normalizeTagList([picked, ...draftGenres]);
      renderGenreChips();
    });
  }
  
  return {
    toggleTvFields,
    updateEditDuplicateWarning,
    openEditModal,
    closeEditModal,
    handleEditSubmit
  };
}