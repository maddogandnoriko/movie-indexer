// Media Parsing, Normalization, and Grouping
import { Input, ALL_FORMATS, BlobSource } from "./vendor/mediabunny.min.mjs";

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

  list.push(normalizedIncoming);
  return normalizedIncoming;
}

export function analyzeTvGaps(item, options = {}) {
  const { checkLeadingSeasons = true } = options;

  if (!item || item.type !== "tv") {
    return {
      hasGaps: false,
      missingSeasons: [],
      missingSeasonLabel: "",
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
    for (let s = 1; s < seasons[0]; s++) {
      missingSeasons.push(s);
    }
  }

  for (let i = 0; i < seasons.length - 1; i++) {
    const curr = seasons[i];
    const next = seasons[i + 1];
    if (next - curr > 1) {
      for (let s = curr + 1; s < next; s++) {
        missingSeasons.push(s);
      }
    }
  }

  const missingSeasonLabel = missingSeasons.length
    ? `Missing ${formatSeasonRange(missingSeasons)}`
    : "";

  let episodeWarning = "";
  if (seasons.length > 1 && episodes === 0) {
    episodeWarning = "Episode count missing";
  } else if (seasons.length >= 2 && episodes > 0 && episodes < seasons.length) {
    episodeWarning = "Low episode count";
  } else if (seasons.length === 0 && episodes > 0 && !item.needsRename) {
    episodeWarning = "Seasons unassigned";
  }

  const hasGaps = missingSeasons.length > 0 || Boolean(episodeWarning);
  const badgeText = missingSeasonLabel || episodeWarning || "";

  return {
    hasGaps,
    missingSeasons,
    missingSeasonLabel,
    episodeWarning,
    badgeText
  };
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

function normalizeResolutionTier(width = 0, height = 0) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0 || w > 7680 || h > 4320) return "";
  if (w >= 3840 || h >= 2160) return "4K";
  if (h >= 720 || w >= 1280) return "HD";
  return "SD";
}

function normalizeCodecName(raw = "") {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s === "hevc" || s === "h265" || s === "x265") return "HEVC";
  if (s === "av1") return "AV1";
  if (s === "avc" || s === "h264" || s === "x264") return "x264";
  return s.toUpperCase();
}

export async function probeMediaFile(file) {
  if (!file || typeof file.slice !== "function") {
    return {
      resolution: "",
      codec: "",
      probeFailed: true,
      probeStatus: "unprobed",
      probeReason: "no-file"
    };
  }

  let input = null;
  let readError = null;

  try {
    const source = new BlobSource(file, {
      handleUnhandledError: (err) => {
        readError = err || new Error("blob-read-error");
      }
    });

    input = new Input({
      formats: ALL_FORMATS,
      source
    });

    const videoTrack = await input.getPrimaryVideoTrack();

    if (readError) {
      return {
        resolution: "",
        codec: "",
        probeFailed: true,
        probeStatus: "unprobed",
        probeReason: readError?.name || "read-error"
      };
    }

    if (!videoTrack) {
      return {
        resolution: "",
        codec: "",
        probeFailed: true,
        probeStatus: "broken",
        probeReason: "no-video-track"
      };
    }

    const width = Number(videoTrack.displayWidth || videoTrack.codedWidth || 0);
    const height = Number(videoTrack.displayHeight || videoTrack.codedHeight || 0);
    const resolution = normalizeResolutionTier(width, height);
    const codec = normalizeCodecName(videoTrack.codec || "");
    const missingBoth = !resolution && !codec;

    return {
      resolution,
      codec,
      probeFailed: !resolution || !codec,
      probeStatus: missingBoth ? "broken" : "incomplete",
      probeReason: !resolution && !codec
        ? "missing-both"
        : !resolution
          ? "missing-resolution"
          : !codec
            ? "missing-codec"
            : "ok"
    };
  } catch (err) {
    const name = String(err?.name || "");
    const isHandleOrIoError =
      readError !== null ||
      name === "InvalidStateError" ||
      name === "NotReadableError" ||
      name === "AbortError" ||
      name === "NotFoundError";

    return {
      resolution: "",
      codec: "",
      probeFailed: true,
      probeStatus: isHandleOrIoError ? "unprobed" : "broken",
      probeReason: name || "parse-error"
    };
  } finally {
    if (input && typeof input.dispose === "function") {
      input.dispose();
    }
  }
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