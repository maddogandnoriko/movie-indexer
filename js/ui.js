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
    sizeBytes: Math.max(0, Number(incoming.sizeBytes) || 0)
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
      
      for (const p of existingPaths) {
        const nk = normalizePathKey(p);
        if (nk && !sizeMap.has(nk) && Number(existingTv.sizeBytes) > 0 && existingPaths.length === 1) {
          sizeMap.set(nk, Number(existingTv.sizeBytes));
        }
      }
      
      let hasNewPath = false;
      for (const p of normalizedIncoming.paths) {
        const nk = normalizePathKey(p);
        if (!nk) continue;
        if (!sizeMap.has(nk)) {
          hasNewPath = true;
        }
        if (normalizedIncoming.sizeBytes > 0) {
          sizeMap.set(nk, normalizedIncoming.sizeBytes);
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
      if (isNewPath) {
        existingTv.episodes = (Number(existingTv.episodes) || 0) + (Number(normalizedIncoming.episodes) || 1);
      }
      
      
      if (hasNewPath) {
        existingTv.episodes = (Number(existingTv.episodes) || 0) + (Number(normalizedIncoming.episodes) || 1);
      }
      
      
      if (!existingTv.year && normalizedIncoming.year) {
        existingTv.year = normalizedIncoming.year;
      }
      if (normalizedIncoming.needsRename) {
        existingTv.needsRename = true;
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
