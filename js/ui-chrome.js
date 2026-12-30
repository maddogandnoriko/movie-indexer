import { formatFileSize, normalizePathKey } from "./media.js";
import { DEFAULT_SETTINGS, saveLibraryState, updateBackupBadge } from "./storage.js";

export function createUiChrome({ state, dom, render }) {
  let scanStatusTimer = null;
  let swRegistration = null;

  function syncLayoutOffsets() {
    const header = dom.appHeader;
    if (!header) return;
    const headerHeight = header.getBoundingClientRect().height;
    if (dom.azBar) {
      dom.azBar.style.top = `${Math.round(headerHeight + 6)}px`;
      dom.azBar.style.maxHeight = `calc(100dvh - ${Math.round(headerHeight + 18)}px)`;
    }
    document.documentElement.style.setProperty(
      "--header-offset",
      `${Math.round(headerHeight + 12)}px`
    );
  }

  function setScanStatus(message, mode = "active", autoHideMs = 0) {
    if (!dom.scanStatusBar || !dom.scanStatusText) return;
    if (scanStatusTimer) {
      clearTimeout(scanStatusTimer);
      scanStatusTimer = null;
    }

    dom.scanStatusText.textContent = message;
    dom.scanStatusBar.classList.remove("hidden", "is-done", "is-error");
    if (mode === "done") dom.scanStatusBar.classList.add("is-done");
    if (mode === "error") dom.scanStatusBar.classList.add("is-error");

    syncLayoutOffsets();

    if (autoHideMs > 0) {
      scanStatusTimer = setTimeout(() => {
        dom.scanStatusBar.classList.add("hidden");
        syncLayoutOffsets();
      }, autoHideMs);
    }
  }

  function dismissScanStatus() {
    if (scanStatusTimer) {
      clearTimeout(scanStatusTimer);
      scanStatusTimer = null;
    }
    dom.scanStatusBar?.classList.add("hidden");
    syncLayoutOffsets();
  }

  function setScanningUi(isScanning) {
    if (dom.scanFolderBtn) {
      dom.scanFolderBtn.disabled = isScanning;
      dom.scanFolderBtn.textContent = isScanning ? "Scanning..." : "Scan Folder";
    }
    if (dom.cancelScanBtn) {
      dom.cancelScanBtn.classList.toggle("hidden", !isScanning);
    }
  }

  function setLibraryLoading(isLoading, message = "Loading library…") {
    if (!dom.libraryContainer || !isLoading) return;
    dom.libraryContainer.innerHTML = `
      <div class="loading-state" role="status">
        <span class="loading-spinner" aria-hidden="true"></span>
        <span>${message}</span>
      </div>
    `;
  }

  async function loadAppVersion() {
    try {
      const res = await fetch("./version.json", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const version = String(data?.version || "").trim();
      if (version && dom.appVersionLabel) {
        dom.appVersionLabel.textContent = `Version ${version}`;
      }
    } catch (err) {
      console.warn("Could not read version.json:", err);
    }
  }

  function renderLibraryStorageSummary() {
    if (!dom.libraryStorageSummary) return;

    const owned = state.items.filter((it) => it.status === "owned");
    const movieCount = owned.filter((it) => it.type === "movie").length;
    const tvCount = owned.filter((it) => it.type === "tv").length;

    const seenPaths = new Set();
    let totalBytes = 0;

    for (const it of owned) {
      const fileSizes = it?.fileSizes && typeof it.fileSizes === "object" ? it.fileSizes : null;
      const sizeEntries = fileSizes ? Object.entries(fileSizes) : [];

      if (sizeEntries.length > 0) {
        for (const [rawPath, rawBytes] of sizeEntries) {
          const key = normalizePathKey(rawPath);
          const bytes = Math.max(0, Number(rawBytes) || 0);
          if (key && seenPaths.has(key)) continue;
          if (key) seenPaths.add(key);
          totalBytes += bytes;
        }
      } else {
        const primaryPath =
          Array.isArray(it?.paths) && it.paths.length
            ? normalizePathKey(it.paths[0])
            : it?.path
              ? normalizePathKey(it.path)
              : "";
        if (primaryPath && seenPaths.has(primaryPath)) continue;
        if (primaryPath) seenPaths.add(primaryPath);
        totalBytes += Math.max(0, Number(it?.sizeBytes) || 0);
      }
    }

    const sizeText = formatFileSize(totalBytes) || "0 B";
    dom.libraryStorageSummary.textContent =
      `Total: ${movieCount} ${movieCount === 1 ? "movie" : "movies"} · ` +
      `${tvCount} ${tvCount === 1 ? "show" : "shows"} · ${sizeText}`;
  }

  function syncSettingsInputs() {
    if (dom.settingShowDelete) dom.settingShowDelete.checked = Boolean(state.settings.showDelete);
    if (dom.settingSimpleView) dom.settingSimpleView.checked = Boolean(state.settings.simpleView);
    if (dom.settingGroupTv) dom.settingGroupTv.checked = Boolean(state.settings.groupTv);
    if (dom.settingStripExt) dom.settingStripExt.checked = Boolean(state.settings.stripExt);
  }

  function setUpdateStatus(text) {
    if (dom.updateStatusText) {
      dom.updateStatusText.textContent = text;
    }
  }

  function openSettingsModal() {
    syncSettingsInputs();
    if (dom.appVersionLabel && !dom.appVersionLabel.textContent.trim()) {
      dom.appVersionLabel.textContent = "Version ...";
    }
    updateBackupBadge(dom.backupStatusBadge, state.items.length);
    loadAppVersion();
    renderLibraryStorageSummary();
    setUpdateStatus("");
    dom.settingsModal.classList.remove("hidden");
  }

  function closeSettingsModal() {
    dom.settingsModal.classList.add("hidden");
  }

  function saveSettingsModal() {
    state.settings = {
      showDelete: Boolean(dom.settingShowDelete.checked),
      simpleView: Boolean(dom.settingSimpleView.checked),
      groupTv: Boolean(dom.settingGroupTv.checked),
      stripExt: Boolean(dom.settingStripExt.checked)
    };
    saveLibraryState(state.items, state.settings);
    closeSettingsModal();
    render();
  }

  function resetViewPreferences() {
    state.settings = { ...DEFAULT_SETTINGS };
    syncSettingsInputs();
    saveLibraryState(state.items, state.settings);
    render();
  }

  function showSwUpdateToast(registration, onFallbackReload) {
    const waiting = registration?.waiting || registration?.installing;
    if (!waiting || !dom.swUpdateToast || !dom.reloadSwBtn) return;

    dom.swUpdateToast.classList.remove("hidden");
    dom.reloadSwBtn.disabled = false;

    const handleReload = () => {
      dom.reloadSwBtn.disabled = true;
      const target = registration.waiting || waiting;
      target.postMessage({ type: "SKIP_WAITING" });
      window.setTimeout(() => {
        onFallbackReload?.();
      }, 1500);
    };

    const handleDismiss = () => {
      dom.swUpdateToast.classList.add("hidden");
    };

    dom.reloadSwBtn.onclick = handleReload;
    if (dom.dismissSwToastBtn) {
      dom.dismissSwToastBtn.onclick = handleDismiss;
    }
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;

    const hadControllerAtStart = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadControllerAtStart || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    const attachRegistration = async () => {
      try {
        const reg = await navigator.serviceWorker.register("./service-worker.js", {
          updateViaCache: "none"
        });
        swRegistration = reg;

        const wireWaiting = (worker) => {
          if (!worker) return;
          showSwUpdateToast(reg, () => {
            if (refreshing) return;
            refreshing = true;
            window.location.reload();
          });
        };

        if (reg.waiting && navigator.serviceWorker.controller) {
          wireWaiting(reg.waiting);
        }

        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              wireWaiting(reg.waiting || installing);
            }
          });
        });
      } catch (err) {
        console.error("Service worker registration failed:", err);
      }
    };

    if (document.readyState === "complete") {
      attachRegistration();
    } else {
      window.addEventListener("load", attachRegistration, { once: true });
    }
  }

  async function checkForUpdates() {
    if (!("serviceWorker" in navigator)) {
      setUpdateStatus("Service workers are not supported in this browser.");
      return;
    }

    const btn = dom.checkUpdatesBtn;
    if (btn) btn.disabled = true;
    setUpdateStatus("Checking for updates…");

    try {
      const reg = swRegistration || (await navigator.serviceWorker.getRegistration());
      if (!reg) {
        setUpdateStatus("No active service worker registered yet.");
        return;
      }
      swRegistration = reg;

      await reg.update();

      let remoteVersion = "";
      try {
        const res = await fetch("./version.json", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          remoteVersion = String(data?.version || "").trim();
        }
      } catch {
        // Ignore offline fetch failure; worker state still tells us local status
      }

      if (reg.waiting) {
        showSwUpdateToast(reg);
        setUpdateStatus(
          remoteVersion
            ? `Update ready (${remoteVersion}). Tap Reload in the toast.`
            : "Update ready. Tap Reload in the toast."
        );
        return;
      }

      const installing = reg.installing;
      if (installing) {
        setUpdateStatus("Downloading update…");
        await new Promise((resolve) => {
          const onStateChange = () => {
            if (installing.state === "installed" || installing.state === "redundant") {
              installing.removeEventListener("statechange", onStateChange);
              resolve();
            }
          };
          installing.addEventListener("statechange", onStateChange);
          window.setTimeout(resolve, 4000);
        });

        if (reg.waiting) {
          showSwUpdateToast(reg);
          setUpdateStatus(
            remoteVersion
              ? `Update ready (${remoteVersion}). Tap Reload in the toast.`
              : "Update ready. Tap Reload in the toast."
          );
          return;
        }
      }

      setUpdateStatus(
        remoteVersion ? `Up to date (${remoteVersion}).` : "You are on the latest cached build."
      );
    } catch (err) {
      console.warn("Update check failed:", err);
      setUpdateStatus("Could not check for updates.");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  return {
    syncLayoutOffsets,
    setScanStatus,
    dismissScanStatus,
    setScanningUi,
    setLibraryLoading,
    openSettingsModal,
    closeSettingsModal,
    saveSettingsModal,
    resetViewPreferences,
    registerServiceWorker,
    checkForUpdates
  };
}