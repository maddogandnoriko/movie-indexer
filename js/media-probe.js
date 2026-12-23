// Strict no-guess container probe + <video> dimension fallback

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
  if (w <= 0 || h <= 0 || w > 7680 || h > 4320) return "";
  if (w >= 3840 || h >= 2160) return "4K";
  if (h >= 720 || w >= 1280) return "HD";
  return "SD";
}

export function normalizeCodecName(raw = "") {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s === "hevc" || s === "hvc1" || s === "hev1" || s.includes("v_mpegh/iso/hevc")) return "HEVC";
  if (s === "av1" || s === "av01" || s.includes("v_av1")) return "AV1";
  if (s === "x264" || s === "avc1" || s === "avc3" || s.includes("v_mpeg4/iso/avc")) return "x264";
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
        size = view.getUint32(offset + 8) * 2 ** 32 + view.getUint32(offset + 12);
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
        bodyStart + 28 <= bodyEnd
      ) {
        const w = view.getUint16(bodyStart + 24);
        const h = view.getUint16(bodyStart + 26);
        if (w > 0 && h > 0 && w <= 7680 && h <= 4320) {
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

async function probeMkvCodecOnly(file) {
  const headBytes = Math.min(file.size, 2 * 1024 * 1024);
  const text = await file.slice(0, headBytes).text();
  if (text.includes("V_MPEGH/ISO/HEVC")) return "HEVC";
  if (text.includes("V_AV1")) return "AV1";
  if (text.includes("V_MPEG4/ISO/AVC")) return "x264";
  return "";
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

export async function probeMediaFile(file) {
  if (!file || typeof file.slice !== "function") {
    return { width: 0, height: 0, resolution: "", codec: "", probeFailed: true, reason: "no-file" };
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
      rawCodec = await probeMkvCodecOnly(file);
    }
  } catch {
    // Leave fields empty rather than guessing
  }

  if ((!width || !height) && typeof document !== "undefined" && ext !== "mkv") {
    const dim = await probeVideoElementDimensions(file);
    width = dim.width;
    height = dim.height;
  }

  const resolution = normalizeResolutionTier(width, height);
  const codec = normalizeCodecName(rawCodec);
  const reasons = [];
  if (!resolution) reasons.push("no-resolution");
  if (!codec) reasons.push("no-codec");

  return {
    width,
    height,
    resolution,
    codec,
    probeFailed: reasons.length > 0,
    reason: reasons.join("+") || "ok"
  };
}