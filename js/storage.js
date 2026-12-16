export const STORAGE_KEY = "savedMediaLibrary";
export const SETTINGS_KEY = "mediaIndexerSettings";
export const BACKUP_KEY = "mediaIndexerLastBackup";
export const DEFAULT_SETTINGS = {
  showDelete: true,
  simpleView: false,
  groupTv: true,
  stripExt: true
};

export function loadState() {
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

export function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.items));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  } catch (err) {
    console.error("Failed to save state:", err);
  }
}

export function updateBackupBadge() {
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

export function csvEscape(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
  
export function exportLibraryCsv() {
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

export function splitCsvRow(line) {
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