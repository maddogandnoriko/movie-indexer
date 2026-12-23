import { Input, ALL_FORMATS, BlobSource } from "./vendor/mediabunny.min.mjs";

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
    return { resolution: "", codec: "", probeFailed: true };
  }

  let input = null;
  try {
    input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(file)
    });

    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) {
      return { resolution: "", codec: "", probeFailed: true };
    }

    const width = Number(videoTrack.displayWidth || videoTrack.codedWidth || 0);
    const height = Number(videoTrack.displayHeight || videoTrack.codedHeight || 0);
    const resolution = normalizeResolutionTier(width, height);
    const codec = normalizeCodecName(videoTrack.codec || "");

    return {
      resolution,
      codec,
      probeFailed: !resolution || !codec
    };
  } catch {
    return { resolution: "", codec: "", probeFailed: true };
  } finally {
    if (input && typeof input.dispose === "function") {
      input.dispose();
    }
  }
}