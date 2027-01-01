// Persistence, CSV Import/Export, and Backups

import {
  extractAndStripYear,
  parseSeasonInput,
  formatSeasonRange,
  parseMediaEntry,
  mergeMediaEntry,
  detectMediaType,
  detectResolution,
  getTitleYearMatchKey,
  normalizeTitleForKey
} from "./media.js";

export const STORAGE_KEY = "savedMediaLibrary";
export const SETTINGS_KEY = "mediaIndexerSettings";
export const BACKUP_KEY = "mediaIndexerLastBackup";
export const DEFAULT_SETTINGS = {
  showDelete: true,
  simpleView: false,
  groupTv: true,
  stripExt: true
};

function defaultMakeId() {
  return "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function normalizeGenreList(raw) {
  const parts = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split('|')
      : [];

  const seen = new Map();
  for (const entry of parts) {
    const clean = String(entry || "").trim().replace(/\s+/g, " ");
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, key === "anime" ? "Anime" : clean);
    }
  }
  return Array.from(seen.values());
}

export function loadLibraryState(createId = defaultMakeId) {
  let items = [];
  let settings = { ...DEFAULT_SETTINGS };

  try {
    const rawItems = localStorage.getItem(STORAGE_KEY);
    if (rawItems) {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) {
        items = parsed.map((item) => {
          const seasons = Array.isArray(item.seasons)
            ? item.seasons
            : parseSeasonInput(item.seasons || "");
          const episodes = Number(item.episodes) > 0 ? Number(item.episodes) : 0;
          const type = detectMediaType(item.title, item.path, seasons, episodes, item.type);
          const resolution = item.resolution || detectResolution(item.title, item.path);
          const sizeBytes = Number(item.sizeBytes) > 0 ? Number(item.sizeBytes) : 0;
        
          const sizePaths = Object.keys(fileSizes).filter(Boolean);
          const paths = Array.from(
            new Set([
              ...(Array.isArray(item.paths) ? item.paths.filter(Boolean) : []),
              ...(item.path ? [String(item.path)] : []),
              ...sizePaths
            ])
          );
          
          const fileSizes =
            item.fileSizes && typeof item.fileSizes === "object" && !Array.isArray(item.fileSizes)
              ? { ...item.fileSizes }
              : {};
          
          const rawDur = item?.durationSec;
          const durationSec =
            rawDur === 0 || (rawDur !== "" && rawDur !== null && rawDur !== undefined && Number.isFinite(Number(rawDur)) && Number(rawDur) >= 0)
            ? Number(rawDur)
            : null;

          const rawTrackCount = item?.audioTrackCount;
          const audioTrackCount =
            rawTrackCount !== "" &&
            rawTrackCount !== null &&
            rawTrackCount !== undefined &&
            Number.isFinite(Number(rawTrackCount)) &&
            Number(rawTrackCount) > 0
              ? Math.floor(Number(rawTrackCount))
              : null;
          
          const audioLanguages = Array.from(
            new Set(
              (Array.isArray(item?.audioLanguages) ? item.audioLanguages : [])
                .map((l) => String(l || "").trim().toLowerCase())
                .filter(Boolean)
            )
          );

          const externalSubtitleLangs = Array.from(
            new Set(
              (Array.isArray(item?.externalSubtitleLangs) ? item.externalSubtitleLangs : [])
                .map((l) => String(l || "").trim().toLowerCase())
                .filter(Boolean)
            )
          );

          const genres = normalizeGenreList(item?.genres);
          
          return {
            id: item.id || createId(),
            status: item.status === "wishlist" ? "wishlist" : "owned",
            type,
            title: String(item.title || "").trim(),
            year: item.year ? String(item.year).trim() : "",
            seasons,
            episodes,
            path: item.path ? String(item.path) : paths[0] || "",
            paths,
            fileSizes,
            resolution,
            sizeBytes,
            codec: item.codec ? String(item.codec).trim() : "",
            audio: item.audio ? String(item.audio).trim() : "",
            audios: Array.isArray(item.audios)
              ? Array.from(new Set(item.audios.filter(Boolean)))
              : item.audio
                ? [String(item.audio).trim()]
                : [],
            audioTrackCount,
            audioLanguages,
            durationSec,
            hasExternalSubtitles: Boolean(item.hasExternalSubtitles || externalSubtitleLangs.length > 0),
            externalSubtitleLangs,
            hasSubtitles: Boolean(item.hasSubtitles),
            genres,
            needsRename: Boolean(item.needsRename),
            probeFailed: Boolean(item.probeFailed),
            probeStatus: item.probeStatus
              ? String(item.probeStatus).trim()
              : item.probeFailed
                ? "incomplete"
                : "",
            probeReason: item.probeReason ? String(item.probeReason).trim() : ""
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
      settings = { ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) };
    }
  } catch (err) {
    console.error("Failed to load settings:", err);
  }

  return { items, settings };
}

export function saveLibraryState(items, settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (err) {
    console.error("Failed to save state:", err);
  }
}

export function updateBackupBadge(badgeEl, itemCount = 0) {
  if (!badgeEl) return;
  const rawTs = localStorage.getItem(BACKUP_KEY);
  badgeEl.classList.remove("ok", "stale");

  if (!rawTs) {
    badgeEl.textContent = "Backed up: Never";
    if (itemCount > 0) {
      badgeEl.classList.add("stale");
    }
    return;
  }

  const ts = Number(rawTs);
  if (!Number.isFinite(ts) || ts <= 0) {
    badgeEl.textContent = "Backed up: Never";
    return;
  }

  const elapsedMs = Math.max(0, Date.now() - ts);
  const days = Math.floor(elapsedMs / (1000 * 60 * 60 * 24));

  if (days === 0) {
    badgeEl.textContent = "Backed up: Today";
    badgeEl.classList.add("ok");
  } else if (days === 1) {
    badgeEl.textContent = "Backed up: 1 day ago";
    badgeEl.classList.add("ok");
  } else {
    badgeEl.textContent = `Backed up: ${days} days ago`;
    badgeEl.classList.add(days >= 14 ? "stale" : "ok");
  }
}

export function csvEscape(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportLibraryCsv(items, badgeEl = null) {
  const list = Array.isArray(items) ? items : [];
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
    "SizeBytes",
    "FileSizes",
    "Codec",
    "Audio",
    "AudioTracks",
    "AudioLangs",
    "Subtitles",
    "ExtSubs",
    "ExtSubLangs",
    "Genres",
    "DurationSec"
  ];
  
  const rows = [headers.join(",")];

  for (const item of list) {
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
        item.sizeBytes,
        JSON.stringify(item.fileSizes || {}),
        item.codec,
        item.audio || "", 
        item.audioTrackCount ?? "",
        Array.isArray(item.audioLanguages) ? item.audioLanguages.join("|") : "",
        item.hasSubtitles ? "Yes" : "No",
        item.hasExternalSubtitles ? "Yes" : "No",
        Array.isArray(item.externalSubtitleLangs) ? item.externalSubtitleLangs.join("|") : "",
        normalizeGenreList(item.genres).join("|"),
        item.durationSec ?? ""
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
  updateBackupBadge(badgeEl, list.length);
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

export function parseTextOrCsvList(text, existingItems = [], createId = defaultMakeId) {
  const items = Array.isArray(existingItems) ? [...existingItems] : [];
  const cleanText = String(text || "").replace(/^\uFEFF/, "");
  const lines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const stats = { added: 0, merged: 0, skipped: 0 };

  if (!lines.length) {
    return { items, hasWishlist: false, hasOwned: false, stats };
  }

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
      firstCells.includes("sizebytes") ||
      firstCells.includes("filesizes") ||
      firstCells.includes("codec") || 
      firstCells.includes("audio") || 
      firstCells.includes("audiotracks") ||
      firstCells.includes("audiolangs") ||
      firstCells.includes("subtitles") ||
      firstCells.includes("extsubs") || 
      firstCells.includes("extsublangs") || 
      firstCells.includes("genres") ||
      firstCells.includes("durationsec")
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

      const rawDurationSec = colIndex.durationsec !== undefined ? Number(cols[colIndex.durationsec]) : NaN;
      const durationSec = Number.isFinite(rawDurationSec) && rawDurationSec >= 0 ? rawDurationSec : null;

      const rawSizeBytes =
        colIndex.sizebytes !== undefined ? Number(cols[colIndex.sizebytes]) : 0;
      const sizeBytes =
        Number.isFinite(rawSizeBytes) && rawSizeBytes > 0 ? Math.floor(rawSizeBytes) : 0;

      let fileSizes = {};
      if (colIndex.filesizes !== undefined && cols[colIndex.filesizes]) {
        try {
          const parsedSizes = JSON.parse(cols[colIndex.filesizes]);
          if (parsedSizes && typeof parsedSizes === "object" && !Array.isArray(parsedSizes)) {
            fileSizes = parsedSizes;
          }
        } catch {
          fileSizes = {};
        }
      }


      const sizeKeys = Object.keys(fileSizes || {}).filter(Boolean);
      const paths = Array.from(new Set([...(path ? [path] : []), ...sizeKeys]));
      
      const codec =
        colIndex.codec !== undefined ? String(cols[colIndex.codec] ?? "").trim() : "";

      const audio =
        colIndex.audio !== undefined ? String(cols[colIndex.audio] ?? "").trim() : "";

      const rawTrackCount =
        colIndex.audiotracks !== undefined ? Number(cols[colIndex.audiotracks]) : NaN;
      const audioTrackCount =
        Number.isFinite(rawTrackCount) && rawTrackCount > 0
          ? Math.floor(rawTrackCount)
          : null;

      const rawAudioLangs =
        colIndex.audiolangs !== undefined ? String(cols[colIndex.audiolangs] ?? "") : "";
      const audioLanguages = Array.from(
        new Set(
          rawAudioLangs
            .split(/[|;/]+/)
            .map((l) => l.trim().toLowerCase())
            .filter(Boolean)
        )
      );
      
      const rawSubtitles =
        colIndex.subtitles !== undefined
          ? String(cols[colIndex.subtitles] ?? "").trim().toLowerCase()
          : "";
      const hasSubtitles =
        rawSubtitles === "yes" || rawSubtitles === "true" || rawSubtitles === "1";

      const rawExtSubLangs =
        colIndex.extsublangs !== undefined ? String(cols[colIndex.extsublangs] ?? "") : "";
      const externalSubtitleLangs = Array.from(
        new Set(
          rawExtSubLangs
            .split(/[|;/]+/)
            .map((l) => l.trim().toLowerCase())
            .filter(Boolean)
        )
      );

      const rawExtSubs =
        colIndex.extsubs !== undefined
          ? String(cols[colIndex.extsubs] ?? "").trim().toLowerCase()
          : "";
      const hasExternalSubtitles =
        rawExtSubs === "yes" ||
        rawExtSubs === "true" ||
        rawExtSubs === "1" ||
        externalSubtitleLangs.length > 0;

      const genres =
        colIndex.genres !== undefined
          ? normalizeGenreList(cols[colIndex.genres] ?? "")
          : [];
      
      const entry = {
        id: createId(),
        status,
        type,
        title,
        year,
        seasons: type === "tv" ? parsedSeasons : [],
        episodes: type === "tv" ? episodes : 0,
        path,
        //paths: path ? [path] : [],
      
        path: path || paths[0] || "", paths).
        
        
        needsRename,
        resolution,
        sizeBytes,
        fileSizes,
        codec,
        audio, 
        audios: audio ? [audio] : [],
        audioTrackCount,
        audioLanguages,
        hasSubtitles,
        hasExternalSubtitles,
        externalSubtitleLangs,
        genres,
        probeFailed: false,
        durationSec
      };

      if (status === "wishlist") {
        const entryKey = getTitleYearMatchKey(entry);
        const entrySeasons = JSON.stringify(entry.seasons || []);
        const isDup = items.some(
          (it) =>
            it.status === "wishlist" &&
            getTitleYearMatchKey(it) === entryKey &&
            JSON.stringify(it.seasons || []) === entrySeasons
        );

        if (isDup) {
          stats.skipped += 1;
        } else {
          hasWishlist = true;
          items.push(entry);
          stats.added += 1;
        }
      } 
      else {
        const normKey = normalizeTitleForKey(title);
        const existingTv =
          type === "tv"
            ? items.find(
                (it) =>
                  it.status === "owned" &&
                  it.type === "tv" &&
                  normalizeTitleForKey(it.title) === normKey
              )
            : null;

        const beforeTvSize = existingTv ? Number(existingTv.sizeBytes) || 0 : 0;
        const beforeTvEp = existingTv ? Number(existingTv.episodes) || 0 : 0;
        const beforeTvSeasons = existingTv ? JSON.stringify(existingTv.seasons || []) : "[]";
        const beforeTvPaths = existingTv ? (existingTv.paths || []).length : 0;

        const movieKey = getTitleYearMatchKey(entry);
        const existingMovie =
          type === "movie"
            ? items.find(
                (it) =>
                  it.status === "owned" &&
                  it.type === "movie" &&
                  getTitleYearMatchKey(it) === movieKey
              )
            : null;

        hasOwned = true;
        mergeMediaEntry(items, entry);

        if (existingTv && entry.genres.length > 0) {
          existingTv.genres = normalizeGenreList([
            ...(existingTv.genres || []),
            ...entry.genres
          ]);
        }

        if (type === "tv") {
          if (!existingTv) {
            stats.added += 1;
          } else {
            const changed =
              (Number(existingTv.sizeBytes) || 0) !== beforeTvSize ||
              (Number(existingTv.episodes) || 0) !== beforeTvEp ||
              JSON.stringify(existingTv.seasons || []) !== beforeTvSeasons ||
              (existingTv.paths || []).length !== beforeTvPaths;
            if (changed) stats.merged += 1;
            else stats.skipped += 1;
          }
        } else if (existingMovie) {
          stats.skipped += 1;
        } else {
          stats.added += 1;
        }
      }
    }

    return { items, hasWishlist, hasOwned, stats };
  }

  for (const line of lines) {
    const firstCol = splitCsvRow(line)[0].replace(/^["']|["']$/g, "").trim();
    if (!firstCol || /^title$/i.test(firstCol)) continue;
    const parsed = parseMediaEntry(firstCol, firstCol, 0, createId());

    if (parsed.type === "tv") {
      const normKey = normalizeTitleForKey(parsed.title);
      const existingTv = items.find(
        (it) =>
          it.status === "owned" &&
          it.type === "tv" &&
          normalizeTitleForKey(it.title) === normKey
      );
      const beforeLen = items.length;
      const beforeEp = existingTv ? Number(existingTv.episodes) || 0 : 0;
      mergeMediaEntry(items, parsed);
      hasOwned = true;
      if (items.length > beforeLen) stats.added += 1;
      else if ((Number(existingTv?.episodes) || 0) !== beforeEp) stats.merged += 1;
      else stats.skipped += 1;
    } else {
      const movieKey = getTitleYearMatchKey(parsed);
      const existed = items.some(
        (it) => it.status === "owned" && it.type === "movie" && getTitleYearMatchKey(it) === movieKey
      );
      mergeMediaEntry(items, parsed);
      hasOwned = true;
      if (existed) stats.skipped += 1;
      else stats.added += 1;
    }
  }

  return { items, hasWishlist, hasOwned, stats };
}




