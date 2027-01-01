// Media Parsing, Normalization, and Grouping
import { normalizeResolutionTier, normalizeCodecName, probeMediaFile } from "./media-probe.js";

export const VIDEO_EXT_RE = /\.(mp4|mkv|avi|mov|wmv|flv|webm|m4v|mpg|mpeg|ts|m2ts|vob)$/i;

const RELEASE_TAG_RE =
  /\b(?:2160p|4k|uhd|1080p|1080i|720p|480p|576p|360p|fhd|full\s*hd|hd|sd|web-?dl|webrip|bluray|bdrip|brrip|hdrip|dvd|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|avc|av1|aac|ac3|eac3|dts|atmos|hdr|hdr10|dv|dolby\s*vision|cam|hdcam|ts|proper|repack)\b/gi;

const RESOLUTION_RANK = {
  "": 0,
  sd: 1,
  hd: 2,
  "4k": 3
};

export function stripExtension(name) {
  return String(name || "").replace(VIDEO_EXT_RE, "");
}

export function cleanParsedTitle(raw = "") {
  return String(raw || "")
    .replace(/[._]+/g, " ")
    .replace(/\[(?:[^\]]*)\]/g, " ")
    .replace(RELEASE_TAG_RE, " ")
    .replace(/\s*-\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function extractAndStripYear(title, explicitYear = "") {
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

export function normalizeTitleForKey(title) {
  let clean = stripExtension(String(title || ""))
    .replace(/\(\b(19|20)\d{2}\b\)/g, " ")
    .replace(/\bS\d{1,2}(?:E\d{1,2})?\b/gi, " ")
    .replace(/\b\d{1,2}x\d{1,2}\b/gi, " ")
    .replace(/\bE\d{1,2}\b/gi, " ")
    .replace(/\bSeason\s*\d{1,2}\b/gi, " ")
    .replace(RELEASE_TAG_RE, " ")
    .replace(/[,_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const trailingMatch = clean.match(/^(.*?),\s*(the|a|an)$/i);
  if (trailingMatch) {
    clean = `${trailingMatch[2]} ${trailingMatch[1]}`.trim();
  }

  return clean.toLowerCase();
}

export function sortKeyTitle(title) {
  return String(title || "")
    .trim()
    .replace(/^(the|a|an)\s+/i, "")
    .toLowerCase();
}

/*
export function parseSeasonInput(input) {
  if (Array.isArray(input)) {
    return input
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .sort((a, b) => a - b);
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
*/
export function parseSeasonInput(input) {
  if (Array.isArray(input)) {
    return input
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .sort((a, b) => a - b);
  }
  const nums = new Set();
  const parts = String(input || "").split(",");
  for (const part of parts) {
    const trimmed = part
      .trim()
      .replace(/^(?:season\s*|s)/i, "")
      .replace(/-\s*(?:season\s*|s)/i, "-");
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

export function formatSeasonRange(seasons) {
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

export function extractSeasonsFromContext(text = "", explicitSeasons = []) {
  const found = new Set(Array.isArray(explicitSeasons) ? explicitSeasons : []);
  const src = String(text || "");

  for (const m of src.matchAll(/\bS(\d{1,2})(?:E\d{1,2})?\b/gi)) {
    const n = Number(m[1]);
    if (n > 0) found.add(n);
  }
  for (const m of src.matchAll(/\b(\d{1,2})x\d{1,2}\b/gi)) {
    const n = Number(m[1]);
    if (n > 0) found.add(n);
  }
  for (const m of src.matchAll(/\bSeason\s*(\d{1,2})\b/gi)) {
    const n = Number(m[1]);
    if (n > 0) found.add(n);
  }

  return Array.from(found).sort((a, b) => a - b);
}

export function detectMediaType(title = "", path = "", seasons = [], episodes = 0, explicitType = "") {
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

export function detectResolution(title = "", path = "") {
  const combined = `${title} ${path}`;
  if (/\b(?:2160p|4k|uhd)\b/i.test(combined)) return "4K";
  if (/\b(?:1080p|1080i|720p|fhd|full\s*hd|hd)\b/i.test(combined)) return "HD";
  if (/\b(?:480p|576p|360p|sd|dvd|dvdrip|cam|ts|hdcam)\b/i.test(combined)) return "SD";
  return "";
}

export function getResolutionRank(resolution = "") {
  const key = String(resolution || "").trim().toLowerCase();
  return RESOLUTION_RANK[key] ?? 0;
}

export function formatFileSize(bytes) {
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

export function parseSizeInput(input) {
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

export function parseMediaEntry(rawName, relativePath = "", sizeBytes = 0, id = "") {
  const resolvedPath = relativePath || rawName;
  const cleanedBase = stripExtension(rawName).replace(/[_]+/g, " ").trim();
  const yearMatch = cleanedBase.match(/\(?\b((?:19|20)\d{2})\b\)?/);
  const year = yearMatch ? yearMatch[1] : "";

  const resolution = detectResolution(rawName, resolvedPath);
  const cleanSize = Number(sizeBytes) > 0 ? Number(sizeBytes) : 0;

  const sxeMatch = cleanedBase.match(/^(.*?)[.\s\-_]+S(\d{1,2})E(\d{1,2})/i);
  const xMatch = cleanedBase.match(/^(.*?)[.\s\-_]+(\d{1,2})x(\d{1,2})/i);
  const orphanEpMatch = cleanedBase.match(/^(.*?)\s*-\s*E(\d{1,2})\b/i);
  const seasonOnlyMatch = cleanedBase.match(/^(.*?)[.\s\-_]+(?:Season\s*(\d{1,2})|S(\d{1,2}))\b/i);

  if (sxeMatch || xMatch) {
    const match = sxeMatch || xMatch;
    const showTitle = cleanParsedTitle(match[1]) || cleanParsedTitle(cleanedBase);
    const seasons = extractSeasonsFromContext(`${rawName} ${resolvedPath}`, [Number(match[2])]);

    return {
      id,
      status: "owned",
      type: "tv",
      title: showTitle,
      year,
      seasons,
      episodes: 1,
      path: resolvedPath,
      paths: [resolvedPath],
      resolution,
      sizeBytes: cleanSize,
      needsRename: false
    };
  }

  if (orphanEpMatch) {
    const rawShow = orphanEpMatch[1];
    const showTitle = cleanParsedTitle(rawShow) || cleanParsedTitle(cleanedBase);
    const seasons = extractSeasonsFromContext(resolvedPath, []);

    return {
      id,
      status: "owned",
      type: "tv",
      title: showTitle,
      year,
      seasons,
      episodes: 1,
      path: resolvedPath,
      paths: [resolvedPath],
      resolution,
      sizeBytes: cleanSize,
      needsRename: seasons.length === 0
    };
  }

  if (seasonOnlyMatch || /\bSeason\s*\d{1,2}\b/i.test(resolvedPath)) {
    const rawTitle = seasonOnlyMatch ? seasonOnlyMatch[1] : cleanedBase;
    const seasons = extractSeasonsFromContext(`${rawName} ${resolvedPath}`, []);
    const showTitle = cleanParsedTitle(rawTitle) || cleanParsedTitle(cleanedBase);

    return {
      id,
      status: "owned",
      type: "tv",
      title: showTitle,
      year,
      seasons,
      episodes: 1,
      path: resolvedPath,
      paths: [resolvedPath],
      resolution,
      sizeBytes: cleanSize,
      needsRename: false
    };
  }

  const movieBase = cleanedBase.replace(/\(?\b(?:19|20)\d{2}\b\)?/g, " ");
  const movieTitle = cleanParsedTitle(movieBase) || cleanParsedTitle(cleanedBase);

  return {
    id,
    status: "owned",
    type: "movie",
    title: movieTitle,
    year,
    seasons: [],
    episodes: 0,
    path: resolvedPath,
    paths: [resolvedPath],
    resolution,
    sizeBytes: cleanSize,
    needsRename: false
  };
}

export function mergeMediaEntry(items, incoming) {
  const list = Array.isArray(items) ? items : [];
  if (!incoming) return null;

  const incomingPaths = Array.isArray(incoming.paths)
    ? incoming.paths.filter(Boolean)
    : incoming.path
      ? [incoming.path]
      : [];

  const normalizedIncoming = {
    ...incoming,
    paths: Array.from(new Set(incomingPaths)),
    path: incoming.path || incomingPaths[0] || "",
    sizeBytes: Math.max(0, Number(incoming.sizeBytes) || 0),
    probeFailed: Boolean(incoming.probeFailed),
    probeStatus: incoming.probeStatus || (incoming.probeFailed ? "incomplete" : ""),
    probeReason: incoming.probeReason || ""
  };

  const incomingAudio = String(normalizedIncoming.audio || "").trim();
  
  if (normalizedIncoming.type === "tv" && normalizedIncoming.status === "owned") {
    const key = normalizeTitleForKey(normalizedIncoming.title);
    const existingTv = list.find(
      (it) => it.status === "owned" && it.type === "tv" && normalizeTitleForKey(it.title) === key
    );

    if (existingTv) {
      const existingRes = Array.isArray(existingTv.resolutions)
        ? existingTv.resolutions
        : existingTv.resolution
          ? [existingTv.resolution]
          : [];
      const incomingRes = Array.isArray(normalizedIncoming.resolutions)
        ? normalizedIncoming.resolutions
        : normalizedIncoming.resolution
          ? [normalizedIncoming.resolution]
          : [];
      const mergedRes = Array.from(new Set([...existingRes, ...incomingRes].filter(Boolean)));

      const existingPaths = Array.isArray(existingTv.paths)
        ? existingTv.paths
        : existingTv.path
          ? [existingTv.path]
          : [];
      const mergedPaths = Array.from(new Set([...existingPaths, ...normalizedIncoming.paths].filter(Boolean)));
      
      // Track size per unique file path so re-scans do not double-count sizeBytes.
      const rawSizes =
        existingTv.fileSizes && typeof existingTv.fileSizes === "object"
          ? existingTv.fileSizes
          : {};
      const sizeMap = new Map();
      for (const [k, v] of Object.entries(rawSizes)) {
        const nk = normalizePathKey(k);
        const bytes = Math.max(0, Number(v) || 0);
        if (nk && bytes > 0) {
          sizeMap.set(nk, Math.max(sizeMap.get(nk) || 0, bytes));
        }
      }
      
      const incomingCodec = String(normalizedIncoming.codec || "").trim();
      if (incomingCodec && !existingTv.codec) {
        existingTv.codec = incomingCodec;
      }

      const existingAudios = Array.isArray(existingTv.audios)
        ? existingTv.audios
        : existingTv.audio
          ? [existingTv.audio]
          : [];

      const existingAudioLangs = Array.isArray(existingTv.audioLanguages)
        ? existingTv.audioLanguages
        : [];
      const incomingAudioLangs = Array.isArray(normalizedIncoming.audioLanguages)
        ? normalizedIncoming.audioLanguages
        : [];
      existingTv.audioLanguages = Array.from(
        new Set([...existingAudioLangs, ...incomingAudioLangs].filter(Boolean))
      );

      const existingTrackCount = Number(existingTv.audioTrackCount) || 0;
      const incomingTrackCount = Number(normalizedIncoming.audioTrackCount) || 0;
      const mergedTrackCount = Math.max(existingTrackCount, incomingTrackCount);
      existingTv.audioTrackCount = mergedTrackCount > 0 ? mergedTrackCount : null;

      const mergedAudios = Array.from(new Set([...existingAudios, incomingAudio].filter(Boolean)));
      existingTv.audios = mergedAudios;
      if (!existingTv.audio && mergedAudios.length > 0) {
        existingTv.audio = mergedAudios[0];
      }
      
      if (normalizedIncoming.hasSubtitles) {
        existingTv.hasSubtitles = true;
      }

      const existingExtLangs = Array.isArray(existingTv.externalSubtitleLangs)
        ? existingTv.externalSubtitleLangs
        : [];
      const incomingExtLangs = Array.isArray(normalizedIncoming.externalSubtitleLangs)
        ? normalizedIncoming.externalSubtitleLangs
        : [];
      existingTv.externalSubtitleLangs = Array.from(
        new Set([...existingExtLangs, ...incomingExtLangs].filter(Boolean))
      );

      for (const p of existingPaths) {
        const nk = normalizePathKey(p);
        if (nk && !sizeMap.has(nk) && Number(existingTv.sizeBytes) > 0 && existingPaths.length === 1) {
          sizeMap.set(nk, Number(existingTv.sizeBytes));
        }
      }
      
      const incomingSizes =
        normalizedIncoming.fileSizes && typeof normalizedIncoming.fileSizes === "object"
          ? normalizedIncoming.fileSizes
          : {};
      
      let hasNewPath = false;
      for (const [k, v] of Object.entries(incomingSizes)) {
        const nk = normalizePathKey(k);
        const bytes = Math.max(0, Number(v) || 0);
        if (nk && bytes > 0) {
          if (!sizeMap.has(nk)) hasNewPath = true;
          sizeMap.set(nk, Math.max(sizeMap.get(nk) || 0, bytes));
        }
      }
      
      for (const p of normalizedIncoming.paths) {
        const nk = normalizePathKey(p);
        if (!nk) continue;
        if (!sizeMap.has(nk)) hasNewPath = true;
        if (normalizedIncoming.sizeBytes > 0) {
          sizeMap.set(nk, Math.max(sizeMap.get(nk) || 0, normalizedIncoming.sizeBytes));
        }
      }

      const existingDuration = Number.isFinite(Number(existingTv?.durationSec))
        ? Number(existingTv.durationSec)
        : null;
      const incomingDuration = Number.isFinite(Number(normalizedIncoming?.durationSec))
        ? Number(normalizedIncoming.durationSec)
        : null;
      
      const mergedDurationSec =
        incomingDuration !== null ? incomingDuration : existingDuration;

      const computedSize =
        sizeMap.size > 0
          ? Array.from(sizeMap.values()).reduce((sum, n) => sum + (Number(n) || 0), 0)
          : Math.max(Number(existingTv.sizeBytes) || 0, normalizedIncoming.sizeBytes);

      const mergedSeasons = new Set([
        ...(existingTv.seasons || []),
        ...(normalizedIncoming.seasons || [])
      ]);

      existingTv.resolutions = mergedRes;
      if (!existingTv.resolution && mergedRes.length > 0) {
        existingTv.resolution = mergedRes[0];
      }
      existingTv.paths = mergedPaths;
      existingTv.path = existingTv.path || mergedPaths[0] || "";
      existingTv.fileSizes = Object.fromEntries(sizeMap);
      existingTv.sizeBytes = computedSize;
      existingTv.seasons = Array.from(mergedSeasons).sort((a, b) => a - b);
      existingTv.durationSec = mergedDurationSec;
      
      if (hasNewPath) {
        existingTv.episodes = (Number(existingTv.episodes) || 0) + (Number(normalizedIncoming.episodes) || 1);
      }
      
      if (!existingTv.year && normalizedIncoming.year) {
        existingTv.year = normalizedIncoming.year;
      }
      if (normalizedIncoming.needsRename) {
        existingTv.needsRename = true;
      }

      const rankProbeStatus = (status = "") => {
        if (status === "broken") return 3;
        if (status === "unprobed") return 2;
        if (status === "incomplete") return 1;
        return 0;
      };
    
      const incomingStatus = normalizedIncoming.probeFailed
        ? normalizedIncoming.probeStatus || "incomplete"
        : "";
      const existingStatus = existingTv.probeFailed
        ? existingTv.probeStatus || "incomplete"
        : "";
    
      if (rankProbeStatus(incomingStatus) > rankProbeStatus(existingStatus)) {
        existingTv.probeStatus = incomingStatus;
        existingTv.probeReason = normalizedIncoming.probeReason || existingTv.probeReason || "";
        existingTv.probeFailed = true;
      } else if (!existingTv.probeFailed && normalizedIncoming.probeFailed) {
        existingTv.probeFailed = true;
        existingTv.probeStatus = incomingStatus;
        existingTv.probeReason = normalizedIncoming.probeReason || "";
      }
    
      return existingTv;
    }
  }

  const initialSizes = {};
  for (const p of normalizedIncoming.paths) {
    const nk = normalizePathKey(p);
    if (nk && normalizedIncoming.sizeBytes > 0) {
      initialSizes[nk] = normalizedIncoming.sizeBytes;
    }
  }
  normalizedIncoming.fileSizes = initialSizes;
  normalizedIncoming.hasSubtitles = Boolean(normalizedIncoming.hasSubtitles);
  normalizedIncoming.audio = incomingAudio;
  normalizedIncoming.audios = incomingAudio ? [incomingAudio] : [];
  normalizedIncoming.audioLanguages = Array.from(
    new Set((Array.isArray(normalizedIncoming.audioLanguages) ? normalizedIncoming.audioLanguages : []).filter(Boolean))
  );
  const initTrackCount = Number(normalizedIncoming.audioTrackCount) || 0;
  normalizedIncoming.audioTrackCount = initTrackCount > 0 ? initTrackCount : null;
  // new-item branch
  normalizedIncoming.hasExternalSubtitles = Boolean(normalizedIncoming.hasExternalSubtitles);
  normalizedIncoming.externalSubtitleLangs = Array.from(
  new Set(
    (Array.isArray(normalizedIncoming.externalSubtitleLangs)
      ? normalizedIncoming.externalSubtitleLangs
      : []
    ).filter(Boolean)
  )
  );
  
  list.push(normalizedIncoming);
  return normalizedIncoming;
}

export function getMediaMatchKey(item) {
  if (!item || !item.title) return "";
  const baseKey = normalizeTitleForKey(item.title);
  if (item.type === "movie") {
    const cleanYear = String(item.year || "").trim();
    return `movie:${baseKey}:${cleanYear}`;
  }
  return `${item.type || "movie"}:${baseKey}`;
}

export function inspectDuplicateAndUpgradeGroups(items = []) {
  const list = Array.isArray(items) ? items : [];
  const groups = new Map();

  for (const item of list) {
    if (!item || !item.title) continue;
    const key = getMediaMatchKey(item);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const results = new Map();

  for (const [key, group] of groups.entries()) {
    if (group.length < 2) {
      results.set(key, {
        count: group.length,
        isDuplicate: false,
        hasUpgrade: false,
        highestResolution: group[0]?.resolution || "",
        upgradeFromResolutions: []
      });
      continue;
    }

    const ranks = group.map((it) => ({
      res: it.resolution || detectResolution(it.title, it.path) || "",
      rank: getResolutionRank(it.resolution || detectResolution(it.title, it.path))
    }));

    const maxRank = Math.max(...ranks.map((r) => r.rank));
    const highestItems = ranks.filter((r) => r.rank === maxRank);
    const lowerItems = ranks.filter((r) => r.rank < maxRank);

    const hasUpgrade = maxRank > 0 && lowerItems.length > 0;
    const isDuplicate =
      (maxRank === 0 && group.length > 1) ||
      highestItems.length > 1 ||
      (!hasUpgrade && group.length > 1);

    const upgradeFromResolutions = Array.from(
      new Set(lowerItems.map((r) => r.res || "Unknown"))
    );

    results.set(key, {
      count: group.length,
      isDuplicate,
      hasUpgrade,
      highestResolution: highestItems[0]?.res || "",
      upgradeFromResolutions
    });
  }

  return results;
}

export function normalizePathKey(p = "") {
  return String(p || "").replace(/\\/g, "/").trim().toLowerCase();
}

export function mergeFileSizeMaps(baseMap, incomingMap, fallbackPath = "", fallbackBytes = 0) {
  const merged = new Map();

  const absorb = (mapObj) => {
    if (!mapObj || typeof mapObj !== "object") return;
    for (const [rawKey, rawVal] of Object.entries(mapObj)) {
      const key = normalizePathKey(rawKey);
      const bytes = Math.max(0, Number(rawVal) || 0);
      if (key && bytes > 0) {
        merged.set(key, Math.max(merged.get(key) || 0, bytes));
      }
    }
  };

  absorb(baseMap);
  absorb(incomingMap);

  if (merged.size === 0 && fallbackPath && Number(fallbackBytes) > 0) {
    merged.set(normalizePathKey(fallbackPath), Number(fallbackBytes));
  }

  return merged;
}

export function getTitleYearMatchKey(item) {
  if (!item || !item.title) return "";
  const baseKey = normalizeTitleForKey(item.title);
  const year = String(item.year || "").trim();
  const type = item.type || "movie";
  return `${type}:${baseKey}:${year}`;
}

export function findWishlistMatches(items = [], candidate = {}) {
  const targetKey = getTitleYearMatchKey(candidate);
  const targetNormTitle = normalizeTitleForKey(candidate.title || "");
  if (!targetKey && !targetNormTitle) {
    return { exactMatches: [], titleOnlyMatches: [] };
  }

  const exactMatches = [];
  const titleOnlyMatches = [];

  for (const it of Array.isArray(items) ? items : []) {
    if (!it || !it.title) continue;
    const itemKey = getTitleYearMatchKey(it);
    const itemNormTitle = normalizeTitleForKey(it.title);

    if (targetKey && itemKey === targetKey) {
      exactMatches.push(it);
    } else if (
      targetNormTitle &&
      itemNormTitle === targetNormTitle &&
      (it.type || "movie") === (candidate.type || "movie")
    ) {
      titleOnlyMatches.push(it);
    }
  }

  return { exactMatches, titleOnlyMatches };
}

export function detectCodec(title = "", path = "") {
  const combined = `${title} ${path}`;
  if (/\b(?:hevc|h\.?265|x265)\b/i.test(combined)) return "HEVC";
  if (/\b(?:av1)\b/i.test(combined)) return "AV1";
  if (/\b(?:h\.?264|x264|avc)\b/i.test(combined)) return "x264";
  return "";
}

export const SUBTITLE_EXT_RE = /\.(srt|vtt|ass|ssa|sub)$/i;

export function getSubtitleStemAndLang(fileName = "") {
  const clean = String(fileName || "").replace(SUBTITLE_EXT_RE, "");
  const langMatch = clean.match(/^(.*?)[._-]([a-z]{2,3}(?:-[a-z0-9]{2,4})?)(?:[._-](?:sdh|cc|forced))?$/i);
  if (langMatch) {
    const rawLang = langMatch[2].toLowerCase();
    const stem = langMatch[1].trim().toLowerCase();
    if (stem) {
      return { stem, lang: rawLang };
    }
  }
  return { stem: clean.trim().toLowerCase(), lang: "" };
}

export function getMediaStemKey(relPath = "") {
  const norm = String(relPath || "").replace(/\\/g, "/").toLowerCase();
  const slashIdx = norm.lastIndexOf("/");
  const dir = slashIdx >= 0 ? norm.slice(0, slashIdx) : "";
  const base = slashIdx >= 0 ? norm.slice(slashIdx + 1) : norm;
  const stem = stripExtension(base).trim();
  return `${dir}::${stem}`;
}

export function extractSeasonEpisodePairs(item) {
  const sources = [];
  if (Array.isArray(item?.paths)) sources.push(...item.paths);
  if (item?.path) sources.push(item.path);
  if (item?.fileSizes && typeof item.fileSizes === "object") {
    sources.push(...Object.keys(item.fileSizes));
  }

  const bySeason = new Map();
  const seen = new Set();

  for (const raw of sources) {
    const str = String(raw || "");
    if (!str) continue;

    for (const m of str.matchAll(/\bS(\d{1,2})[._ -]?E(\d{1,2})\b|\b(\d{1,2})x(\d{1,2})\b/gi)) {
      const season = Number(m[1] || m[3]);
      const episode = Number(m[2] || m[4]);
      if (!Number.isInteger(season) || !Number.isInteger(episode) || season <= 0 || episode <= 0) {
        continue;
      }
      const key = `${season}:${episode}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (!bySeason.has(season)) bySeason.set(season, new Set());
      bySeason.get(season).add(episode);
    }
  }

  return bySeason;
}

export function computeBitrateMbps(sizeBytes, durationSec) {
  const bytes = Number(sizeBytes);
  const sec = Number(durationSec);
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(sec) || sec <= 0) {
    return null;
  }
  const mbps = (bytes * 8) / sec / 1e6;
  return Number.isFinite(mbps) && mbps > 0 ? mbps : null;
}

export function formatBitrate(sizeBytes, durationSec) {
  const mbps = computeBitrateMbps(sizeBytes, durationSec);
  if (mbps === null) return "";
  return mbps < 1 ? `${(mbps * 1000).toFixed(0)} kbps` : `${mbps.toFixed(1)} Mbps`;
}

const episodeIndexCache = new WeakMap();

function getEpisodeSignature(item) {
  const paths = Array.isArray(item?.paths) ? item.paths : [];
  const lastPath = paths.length ? paths[paths.length - 1] : "";
  const sizeKeys = item?.fileSizes && typeof item.fileSizes === "object"
    ? Object.keys(item.fileSizes).length
    : 0;
  return `${paths.length}|${lastPath}|${item?.path || ""}|${sizeKeys}`;
}

export function getEpisodeIndex(item) {
  if (!item || typeof item !== "object") return new Map();

  const sig = getEpisodeSignature(item);
  const cached = episodeIndexCache.get(item);
  if (cached && cached.sig === sig) {
    return cached.bySeason;
  }

  const sources = [];
  if (Array.isArray(item.paths)) sources.push(...item.paths);
  if (item.path) sources.push(item.path);
  if (item.fileSizes && typeof item.fileSizes === "object") {
    sources.push(...Object.keys(item.fileSizes));
  }

  const bySeason = new Map();
  const seen = new Set();

  for (const raw of sources) {
    const str = String(raw || "");
    if (!str) continue;

    for (const m of str.matchAll(/\bS(\d{1,2})[._ -]?E(\d{1,2})\b|\b(\d{1,2})x(\d{1,2})\b/gi)) {
      const season = Number(m[1] || m[3]);
      const episode = Number(m[2] || m[4]);
      if (!Number.isInteger(season) || !Number.isInteger(episode) || season <= 0 || episode <= 0) {
        continue;
      }
      const key = `${season}:${episode}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (!bySeason.has(season)) bySeason.set(season, new Set());
      bySeason.get(season).add(episode);
    }
  }

  episodeIndexCache.set(item, { sig, bySeason });
  return bySeason;
}

function formatEpisodeCode(n) {
  return `E${String(n).padStart(2, "0")}`;
}

export function analyzeTvGaps(item, options = {}) {
  const { checkLeadingSeasons = true } = options;

  if (!item || item.type !== "tv") {
    return {
      hasGaps: false,
      hasEpisodeGaps: false,
      missingSeasons: [],
      missingSeasonLabel: "",
      missingEpisodesBySeason: [],
      episodeGapSummary: "",
      episodeWarning: "",
      badgeText: ""
    };
  }

  const seasons = Array.isArray(item.seasons)
    ? Array.from(new Set(item.seasons.map(Number).filter((n) => Number.isInteger(n) && n > 0))).sort(
        (a, b) => a - b
      )
    : [];
  const episodes = Number(item.episodes) > 0 ? Math.floor(Number(item.episodes)) : 0;

  const missingSeasons = [];
  if (checkLeadingSeasons && seasons.length > 0 && seasons[0] > 1) {
    for (let s = 1; s < seasons[0]; s++) missingSeasons.push(s);
  }
  for (let i = 0; i < seasons.length - 1; i++) {
    const curr = seasons[i];
    const next = seasons[i + 1];
    if (next - curr > 1) {
      for (let s = curr + 1; s < next; s++) missingSeasons.push(s);
    }
  }

  const seasonEpMap = getEpisodeIndex(item);
  const missingEpisodesBySeason = [];

  for (const [season, epSet] of Array.from(seasonEpMap.entries()).sort((a, b) => a[0] - b[0])) {
    const nums = Array.from(epSet).sort((a, b) => a - b);
    if (nums.length < 2) continue;

    const maxEp = nums[nums.length - 1];
    const missing = [];
    for (let e = 1; e <= maxEp; e++) {
      if (!epSet.has(e)) missing.push(e);
    }

    if (missing.length > 0) {
      missingEpisodesBySeason.push({
        season,
        missing,
        label: `S${season}: Missing ${missing.map(formatEpisodeCode).join(", ")}`
      });
    }
  }

  const missingSeasonLabel = missingSeasons.length
    ? `Missing ${formatSeasonRange(missingSeasons)}`
    : "";
  const episodeGapSummary = missingEpisodesBySeason.map((g) => g.label).join(" · ");

  let episodeWarning = "";
  if (seasons.length > 1 && episodes === 0) {
    episodeWarning = "Episode count missing";
  } else if (seasons.length >= 2 && episodes > 0 && episodes < seasons.length) {
    episodeWarning = "Low episode count";
  } else if (seasons.length === 0 && episodes > 0 && !item.needsRename) {
    episodeWarning = "Seasons unassigned";
  }

  const hasEpisodeGaps = missingEpisodesBySeason.length > 0;
  const hasGaps = missingSeasons.length > 0 || hasEpisodeGaps || Boolean(episodeWarning);

  const badgeParts = [];
  if (missingSeasonLabel) badgeParts.push(missingSeasonLabel);
  if (hasEpisodeGaps) {
    const first = missingEpisodesBySeason[0];
    const preview = first.missing.slice(0, 3).map(formatEpisodeCode).join(", ");
    const extra = first.missing.length > 3 ? ` +${first.missing.length - 3}` : "";
    const moreSeasons = missingEpisodesBySeason.length > 1 ? ` (+${missingEpisodesBySeason.length - 1}s)` : "";
    badgeParts.push(`S${first.season} Missing ${preview}${extra}${moreSeasons}`);
  }
  if (!badgeParts.length && episodeWarning) badgeParts.push(episodeWarning);

  return {
    hasGaps,
    hasEpisodeGaps,
    missingSeasons,
    missingSeasonLabel,
    missingEpisodesBySeason,
    episodeGapSummary,
    episodeWarning,
    badgeText: badgeParts.join(" · ")
  };
}
