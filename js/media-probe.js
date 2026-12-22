// Lightweight slice-based container probe + <video> dimension fallback

function readAscii(view, start, length) {
  let out = "";
  for (let i = 0; i < length; i++) {
    const code = view.getUint8(start + i);
    if (code < 32 || code > 126) return "";
    out += String.fromCharCode(code);
  }
  return out;
}

export function normalizeResolutionTier(width = 0, height = 0) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w >= 3840 || h >= 2160) return "4K";
  if (h >= 720 || w >= 1280) return "HD";
  if (w > 0 || h > 0) return "SD";
  return "";
}

export function normalizeCodecName(raw = "") {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s.includes("hevc") || s.includes("hvc1") || s.includes("hev1") || s.includes("h265") || s.includes("x265")) {
    return "HEVC";
  }
  if (s.includes("av01") || s.includes("av1")) {
    return "AV1";
  }
  if (s.includes("avc") || s.includes("h264") || s.includes("x264")) {
    return "x264";
  }
  return "";
}

async function probeMp4Slice(file) {
  const headBytes = Math.min(file.size, 2 * 1024 * 1024);
  const buf = await file.slice(0, headBytes).arrayBuffer();
  const view = new DataView(buf);
  let width = 0;
  let height = 0;
  let codec = "";

  const scanBoxes = (start, end) => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = view.getUint32(offset);
      const type = readAscii(view, offset + 4, 4);
      let headerSize = 8;

      if (size === 1) {
        if (offset + 16 > end) break;
        const hi = view.getUint32(offset + 8);
        const lo = view.getUint32(offset + 12);
        size = hi * 2 ** 32 + lo;
        headerSize = 16;
      } else if (size === 0) {
        size = end - offset;
      }

      if (!type || size < headerSize || offset + size > end) break;
      const bodyStart = offset + headerSize;
      const bodyEnd = offset + size;

      if (type === "avc1" || type === "avc3") codec = codec || "x264";
      if (type === "hvc1" || type === "hev1") codec = codec || "HEVC";
      if (type === "av01") codec = codec || "AV1";

      if (
        (type === "avc1" || type === "avc3" || type === "hvc1" || type === "hev1" || type === "av01") &&
        bodyStart + 32 <= bodyEnd
      ) {
        const w = view.getUint16(bodyStart + 24);
        const h = view.getUint16(bodyStart + 26);
        if (w > 0 && h > 0) {
          width = w;
          height = h;
        }
      }

      if (type === "moov" || type === "trak" || type === "mdia" || type === "minf" || type === "stbl" || type === "stsd") {
        const nestedStart = type === "stsd" ? bodyStart + 8 : bodyStart;
        if (nestedStart < bodyEnd) scanBoxes(nestedStart, bodyEnd);
      }

      offset += size;
    }
  };

  scanBoxes(0, view.byteLength);
  return { width, height, codec };
}

function readEbmlVint(view, offset, end) {
  if (offset >= end) return null;
  const first = view.getUint8(offset);
  if (first === 0) return null;
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && (first & mask) === 0) {
    len++;
    mask >>= 1;
  }
  if (offset + len > end) return null;
  let val = first & (mask - 1);
  for (let i = 1; i < len; i++) {
    val = val * 256 + view.getUint8(offset + i);
  }
  return { value: val, length: len };
}

function readEbmlUint(view, start, len) {
  let val = 0;
  for (let i = 0; i < len; i++) {
    val = val * 256 + view.getUint8(start + i);
  }
  return val;
}

async function probeMkvSlice(file) {
  const headBytes = Math.min(file.size, 2 * 1024 * 1024);
  const text = await file.slice(0, headBytes).text();
  let codec = "";
  if (text.includes("V_MPEGH/ISO/HEVC")) codec = "HEVC";
  else if (text.includes("V_AV1")) codec = "AV1";
  else if (text.includes("V_MPEG4/ISO/AVC")) codec = "x264";

  const buf = await file.slice(0, headBytes).arrayBuffer();
  const view = new DataView(buf);
  let width = 0;
  let height = 0;

  // EBML element IDs for PixelWidth (0xB0) and PixelHeight (0xBA)
  for (let i = 0; i + 3 < view.byteLength; i++) {
    const b0 = view.getUint8(i);
    const b1 = view.getUint8(i + 1);
    if (b0 === 0x42 && b1 === 0x82) continue;
    if (b0 === 0xDF && b1 === 0xB0) {
      const sz = readEbmlVint(view, i + 2, view.byteLength);
      if (sz && sz.value > 0 && sz.value <= 4 && i + 2 + sz.length + sz.value <= view.byteLength) {
        width = readEbmlUint(view, i + 2 + sz.length, sz.value);
      }
    }
    if (b0 === 0xDF && b1 === 0xBA) {
      const sz = readEbmlVint(view, i + 2, view.byteLength);
      if (sz && sz.value > 0 && sz.value <= 4 && i + 2 + sz.length + sz.value <= view.byteLength) {
        height = readEbmlUint(view, i + 2 + sz.length, sz.value);
      }
    }
    if (width > 0 && height > 0) break;
  }

  return { width, height, codec };
}

function probeVideoElementDimensions(file, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (width = 0, height = 0) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve({ width, height });
    };

    const timer = setTimeout(() => finish(0, 0), timeoutMs);
    video.onloadedmetadata = () => finish(video.videoWidth || 0, video.videoHeight || 0);
    video.onerror = () => finish(0, 0);
    video.src = url;
  });
}

export async function probeMediaFile(file, fallbackCodec = "") {
  if (!file || typeof file.slice !== "function") {
    const codec = normalizeCodecName(fallbackCodec);
    return { width: 0, height: 0, resolution: "", codec, probeFailed: !codec };
  }

  const ext = (file.name.split(".").pop() || "").toLowerCase();
  let width = 0;
  let height = 0;
  let rawCodec = "";

  try {
    if (ext === "mp4" || ext === "m4v" || ext === "mov") {
      const mp4 = await probeMp4Slice(file);
      width = mp4.width;
      height = mp4.height;
      rawCodec = mp4.codec;
    } else if (ext === "mkv" || ext === "webm") {
      const mkv = await probeMkvSlice(file);
      width = mkv.width;
      height = mkv.height;
      rawCodec = mkv.codec;
    }
  } catch {
    // Fall through to video element fallback
  }

  if ((!width || !height) && typeof document !== "undefined") {
    const dim = await probeVideoElementDimensions(file);
    width = width || dim.width;
    height = height || dim.height;
  }

  const resolution = normalizeResolutionTier(width, height);
  const codec = normalizeCodecName(rawCodec) || normalizeCodecName(fallbackCodec);
  const probeFailed = !resolution || !codec;

  return { width, height, resolution, codec, probeFailed };
}