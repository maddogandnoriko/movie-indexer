// String & Title Helpers: 
export function stripExtension(name) {
  return name.replace(VIDEO_EXT_RE, "");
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

// Season & Type Helpers: 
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

// Quality & Size Helpers: 
  detectResolution, 
  formatFileSize, 
  parseSizeInput

// Scanning & Grouping Helpers: 
  parseMediaName, 
  mergeOrAddEntry, 
  getDuplicateKeys