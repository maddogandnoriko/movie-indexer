import { Input, ALL_FORMATS, BlobSource } from "./vendor/mediabunny.min.mjs";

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
  if (s === "hevc" || s === "h265" || s === "x265") return "HEVC";
  if (s === "av1") return "AV1";
  if (s === "avc" || s === "h264" || s === "x264") return "x264";
  return s.toUpperCase();
}

function formatAudioBadge(track) {
  if (!track) return "";
  const rawCodec = String(track.codec || "").trim().toLowerCase();
  if (!rawCodec) return "";

  let codec = rawCodec.toUpperCase();
  if (rawCodec.includes("eac3") || rawCodec === "ec-3") codec = "EAC3";
  else if (rawCodec.includes("ac3") || rawCodec === "a_ac3") codec = "AC3";
  else if (rawCodec.includes("dts")) codec = "DTS";
  else if (rawCodec.includes("truehd")) codec = "TrueHD";
  else if (rawCodec.includes("aac")) codec = "AAC";
  else if (rawCodec.includes("opus")) codec = "Opus";
  else if (rawCodec.includes("flac")) codec = "FLAC";

  const channels = Number(track.numberOfChannels || track.channels || 0);
  if (channels === 6) return `${codec} 5.1`;
  if (channels === 8) return `${codec} 7.1`;
  return codec;
}

export async function probeMediaFile(file) {
  if (!file || typeof file.slice !== "function") {
    return {
      resolution: "",
      codec: "",
      audio: "",
      hasSubtitles: false,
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

    const [videoTrack, audioTrack, hasSubtitles] = await Promise.all([
      input.getPrimaryVideoTrack(),
      typeof input.getPrimaryAudioTrack === "function"
        ? input.getPrimaryAudioTrack().catch(() => null)
        : Promise.resolve(null),
      detectEmbeddedSubtitles(input)
    ]);

    if (readError) {
      return {
        resolution: "",
        codec: "",
        audio: "",
        hasSubtitles: false,
        probeFailed: true,
        probeStatus: "unprobed",
        probeReason: readError?.name || "read-error"
      };
    }

    if (!videoTrack) {
      return {
        resolution: "",
        codec: "",
        audio: formatAudioBadge(audioTrack),
        hasSubtitles,
        probeFailed: true,
        probeStatus: "broken",
        probeReason: "no-video-track"
      };
    }

    const width = Number(videoTrack.displayWidth || videoTrack.codedWidth || 0);
    const height = Number(videoTrack.displayHeight || videoTrack.codedHeight || 0);
    const resolution = normalizeResolutionTier(width, height);
    const codec = normalizeCodecName(videoTrack.codec || "");
    const audio = formatAudioBadge(audioTrack);
    const missingBoth = !resolution && !codec;

    const isIncomplete = !resolution && !codec;

    return {
      resolution,
      codec,
      audio,
      hasSubtitles,
      probeFailed: isIncomplete,
      probeStatus: isIncomplete ? "incomplete" : "ok",
      probeReason: isIncomplete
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
      audio: "",
      hasSubtitles: false,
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




async function detectEmbeddedSubtitles(input) {
  console.log("input.getSubtitleTracks", input.getSubtitleTracks);
  try {
    if (typeof input.getSubtitleTracks === "function") {
      const subs = await input.getSubtitleTracks();
      if (Array.isArray(subs) && subs.length > 0) return true;
    }
    if (typeof input.getTracks === "function") {
      const tracks = await input.getTracks();
      console.log("mediabunny tracks]", tracks);
      if (Array.isArray(tracks)) {
        console.log("Tracks is an Array");


        
tracks.some((t) => {
          console.log("Kind:" + String(t?.type || t?.kind || t?.trackType || "").toLowerCase());
          //const codec = String(t?.codec || "").toLowerCase();
          /*return (
            kind.includes("sub") ||
            kind === "text" ||
            codec.includes("srt") ||
            codec.includes("subrip") ||
            codec.includes("ass") ||
            codec.includes("ssa") ||
            codec.includes("pgs") ||
            codec.includes("vobsub")
          );*/
        });




        
        return tracks.some((t) => {
          const kind = String(t?.type || t?.kind || t?.trackType || "").toLowerCase();
          const codec = String(t?.codec || "").toLowerCase();
          return (
            kind.includes("sub") ||
            kind === "text" ||
            codec.includes("srt") ||
            codec.includes("subrip") ||
            codec.includes("ass") ||
            codec.includes("ssa") ||
            codec.includes("pgs") ||
            codec.includes("vobsub")
          );
        });
      }
    }
  } catch (err) {
    console.warn("[mediabunny subs error]", err);
  }
  return false;
}





