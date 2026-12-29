// import { Input, ALL_FORMATS, BlobSource } from "./vendor/mediabunny.min.mjs";
let mediabunnyPromise = null;

function loadMediabunny() {
  if (!mediabunnyPromise) {
    mediabunnyPromise = import("./vendor/mediabunny.min.mjs").catch((err) => {
      mediabunnyPromise = null; // allow retry on transient network/SW error
      throw err;
    });
  }
  return mediabunnyPromise;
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

async function detectEmbeddedSubtitles(file) {
  if (!file || typeof file.slice !== "function" || file.size < 12) {
    return false;
  }

  try {
    // 1. Read the first 512 KB (covers MKV/WebM headers and fast-start MP4 moov atoms)
    const headSize = Math.min(file.size, 512 * 1024);
    const headBuf = await file.slice(0, headSize).arrayBuffer();
    const headBytes = new Uint8Array(headBuf);

    // EBML header (MKV / WebM): 0x1A 0x45 0xDF 0xA3
    if (
      headBytes.length >= 4 &&
      headBytes[0] === 0x1a &&
      headBytes[1] === 0x45 &&
      headBytes[2] === 0xdf &&
      headBytes[3] === 0xa3
    ) {
      return hasEbmlSubtitleTrack(headBytes);
    }

    // MP4 / MOV: check for 'ftyp' or 'moov' signature
    if (hasMp4SubtitleHandler(headBytes)) {
      return true;
    }

    // Some MP4/MOV files store the 'moov' atom at the end of the file
    if (file.size > headSize) {
      const tailSize = Math.min(file.size - headSize, 4 * 1024 * 1024);
      const tailBuf = await file.slice(file.size - tailSize, file.size).arrayBuffer();
      return hasMp4SubtitleHandler(new Uint8Array(tailBuf));
    }
  } catch {
    // Fallback cleanly to no badge on any read error
  }

  return false;
}

function hasEbmlSubtitleTrack(bytes) {
  // Scan inside the EBML Tracks element (0x16 0x54 0xAE 0x6B) for TrackType (0x83) = 0x11 (subtitle)
  let tracksStart = -1;
  for (let i = 0; i < bytes.length - 4; i++) {
    if (
      bytes[i] === 0x16 &&
      bytes[i + 1] === 0x54 &&
      bytes[i + 2] === 0xae &&
      bytes[i + 3] === 0x6b
    ) {
      tracksStart = i + 4;
      break;
    }
  }
  if (tracksStart === -1) return false;

  // Stop scanning at the first Cluster (0x1F 0x43 0xB6 0x75) if present
  let tracksEnd = bytes.length;
  for (let i = tracksStart; i < bytes.length - 4; i++) {
    if (
      bytes[i] === 0x1f &&
      bytes[i + 1] === 0x43 &&
      bytes[i + 2] === 0xb6 &&
      bytes[i + 3] === 0x75
    ) {
      tracksEnd = i;
      break;
    }
  }

  // TrackType element: ID 0x83, length 0x81 (1 byte), value 0x11 (subtitle)
  for (let i = tracksStart; i < tracksEnd - 3; i++) {
    if (bytes[i] === 0x83 && bytes[i + 1] === 0x81 && bytes[i + 2] === 0x11) {
      return true;
    }
  }
  return false;
}

function hasMp4SubtitleHandler(bytes) {
  // Look for 'hdlr' box followed by handler_type: 'sbtl', 'subt', 'text', or 'clcp'
  const text = new TextDecoder("latin1").decode(bytes);
  const tags = ["sbtl", "subt", "text", "clcp"];
  let idx = text.indexOf("hdlr");
  while (idx !== -1) {
    // handler_type sits 12 bytes after 'hdlr' (4-byte 'hdlr' + 4-byte ver/flags + 4-byte pre_defined)
    const handler = text.slice(idx + 12, idx + 16);
    if (tags.includes(handler)) {
      return true;
    }
    idx = text.indexOf("hdlr", idx + 4);
  }
  return false;
}

async function computeDurationWithTimeout(input, timeoutMs = 1500) {
  if (typeof input?.computeDuration !== "function") {
    return { durationSec: null, timedOut: false };
  }

  let timerId = null;
  try {
    const result = await Promise.race([
      input.computeDuration(undefined, { skipLiveWait: true }),
      new Promise((_, reject) => {
        timerId = setTimeout(() => reject(new Error("duration-timeout")), timeoutMs);
      })
    ]);
    return {
      durationSec: Number.isFinite(result) ? result : null,
      timedOut: false
    };
  } catch (err) {
    if (err?.message === "duration-timeout") {
      return { durationSec: null, timedOut: true };
    }
    return { durationSec: null, timedOut: false };
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

function normalizeAudioLang(raw = "") {
  const s = String(raw || "").trim().toLowerCase().replace(/_/g, "-");
  if (!s || s === "und" || s === "unknown") return "";
  const AUDIO_LANG_MAP = {
    eng: "en", english: "en", en: "en",
    jpn: "ja", japanese: "ja", ja: "ja",
    spa: "es", spanish: "es", es: "es",
    fre: "fr", fra: "fr", french: "fr", fr: "fr",
    ger: "de", deu: "de", german: "de", de: "de",
    ita: "it", italian: "it", it: "it",
    por: "pt", portuguese: "pt", pt: "pt",
    rus: "ru", russian: "ru", ru: "ru",
    kor: "ko", korean: "ko", ko: "ko",
    chi: "zh", zho: "zh", chinese: "zh", zh: "zh",
    hin: "hi", hindi: "hi", hi: "hi"
  };
  const base = s.split("-")[0];
  return AUDIO_LANG_MAP[base] || base;
}

async function readTrackLanguageCode(track) {
  if (!track) return "";

  if (typeof track.getLanguageCode === "function") {
    const code = await track.getLanguageCode().catch(() => "");
    if (code) return String(code);
  }

  return String(
    track.languageCode ||
      track.language ||
      track.lang ||
      track.tags?.language ||
      ""
  );
}

async function inspectAudioTracks(input, primaryAudioTrack) {
  let tracks = [];

  if (typeof input?.getAudioTracks === "function") {
    tracks = await input.getAudioTracks().catch(() => []);
  } else if (Array.isArray(input?.tracks)) {
    tracks = input.tracks.filter((t) => t?.type === "audio" || t?.kind === "audio");
  }

  if (!Array.isArray(tracks) || tracks.length === 0) {
    tracks = primaryAudioTrack ? [primaryAudioTrack] : [];
  }

  const rawLanguages = await Promise.all(
    tracks.map((track) => readTrackLanguageCode(track))
  );

  const languages = Array.from(
    new Set(rawLanguages.map((lang) => normalizeAudioLang(lang)).filter(Boolean))
  );

  return {
    audioTrackCount: tracks.length > 0 ? tracks.length : null,
    audioLanguages: languages
  };
}








export async function probeMediaFile(file) {
  if (!file || typeof file.slice !== "function") {
    return {
      resolution: "",
      codec: "",
      audio: "",
      audioTrackCount: null,
      audioLanguages: [],
      hasSubtitles: false,
      probeFailed: true,
      probeStatus: "unprobed",
      probeReason: "invalid-file"
    };
  }

  let mediabunny = null;
  try {
    mediabunny = await loadMediabunny();
  } catch (err) {
    return {
      resolution: "",
      codec: "",
      audio: "",
      audioTrackCount: null,
      audioLanguages: [],
      hasSubtitles: false,
      probeFailed: true,
      probeStatus: "unprobed",
      probeReason: err?.name || "mediabunny-load-error"
    };
  }

  const { Input, ALL_FORMATS, BlobSource } = mediabunny;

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
    // ...rest of probeMediaFile unchanged
    const [videoTrack, audioTrack, hasSubtitles] = await Promise.all([
      input.getPrimaryVideoTrack(),
      typeof input.getPrimaryAudioTrack === "function"
        ? input.getPrimaryAudioTrack().catch(() => null)
        : Promise.resolve(null),
      detectEmbeddedSubtitles(file)
    ]);
    
    const { audioTrackCount, audioLanguages } = await inspectAudioTracks(input, audioTrack);

    if (readError) {
      return {
        resolution: "",
        codec: "",
        audio: "",
        audioTrackCount: null,
        audioLanguages: [],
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
        audioTrackCount,
        audioLanguages,
        hasSubtitles,
        probeFailed: true,
        probeStatus: "broken",
        probeReason: "no-video-track"
      };
    }

    const resolution = normalizeResolutionTier(
      videoTrack.displayWidth ?? videoTrack.codedWidth,
      videoTrack.displayHeight ?? videoTrack.codedHeight
    );
    const codec = normalizeCodecName(videoTrack.codec);
    const audio = formatAudioBadge(audioTrack);
    
    
    let durationSec = null;
    let durationTimedOut = false;
    
    try {
      if (typeof input.getDurationFromMetadata === "function") {
        durationSec = await input.getDurationFromMetadata();
      }
      if (!Number.isFinite(durationSec) || durationSec <= 0) {
        if (typeof videoTrack.getDurationFromMetadata === "function") {
          durationSec = await videoTrack.getDurationFromMetadata();
        }
      }
      if (!Number.isFinite(durationSec) || durationSec <= 0) {
        const computed = await computeDurationWithTimeout(input, 1500);
        durationTimedOut = computed.timedOut;
        if (Number.isFinite(computed.durationSec)) {
          durationSec = computed.durationSec;
        }
      }
    } catch {
      // Keep durationSec as null so we don't falsely mark uncomputable containers as zero-length
    }
    
    const fileSize = Number(file.size) || 0;
    const isZeroLength =
      fileSize > 0 &&
      typeof durationSec === "number" &&
      Number.isFinite(durationSec) &&
      durationSec <= 0;

    if (isZeroLength) {
      return {
        resolution,
        codec,
        audio,
        audioTrackCount,
        audioLanguages,
        hasSubtitles,
        durationSec: 0,
        probeFailed: true,
        probeStatus: "broken",
        probeReason: "zero-duration"
      };
    }

    const missingBoth = !resolution && !codec;
    const isIncomplete = missingBoth || (durationTimedOut && missingBoth);

    return {
      resolution,
      codec,
      audio,
      audioTrackCount,
      audioLanguages,
      hasSubtitles,
      durationSec: Number.isFinite(durationSec) ? durationSec : null,
      probeFailed: isIncomplete,
      probeStatus: isIncomplete ? "incomplete" : "ok",
      probeReason: durationTimedOut && missingBoth
        ? "duration-timeout"
        : isIncomplete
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
      audioTrackCount: null,
      audioLanguages: [],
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
