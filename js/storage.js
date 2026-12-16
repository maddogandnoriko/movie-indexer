export const STORAGE_KEY = "savedMediaLibrary";
export const SETTINGS_KEY = "mediaIndexerSettings";
export const BACKUP_KEY = "mediaIndexerLastBackup";
export const DEFAULT_SETTINGS = {
    showDelete: true,
    simpleView: false,
    groupTv: true,
    stripExt: true
  };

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

  