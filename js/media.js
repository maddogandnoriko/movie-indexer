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
  parseSeasonInput, 
  formatSeasonRange, 
  detectMediaType

// Quality & Size Helpers: 
  detectResolution, 
  formatFileSize, 
  parseSizeInput

// Scanning & Grouping Helpers: 
  parseMediaName, 
  mergeOrAddEntry, 
  getDuplicateKeys