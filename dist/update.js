// SPDX-License-Identifier: Apache-2.0
//
// In-app updates (tauri-plugin-updater). The app reads latest.json from the
// GitHub releases when it opens, then once a day while it stays open. A newer
// version shows a banner; nothing is downloaded until the user asks for it.
// The plugin only installs an artifact signed with our key (tauri.conf.json).

(() => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const LATER_KEY = "subomatic-update-later";
  const CHECK_TIMEOUT_MS = 15000;

  const banner = document.getElementById("update-banner");
  const text = document.getElementById("update-text");
  const installButton = document.getElementById("update-install");
  const laterButton = document.getElementById("update-later");
  const checkButton = document.getElementById("check-updates");
  const checkResult = document.getElementById("check-result");
  const versionEl = document.getElementById("app-version");

  let update = null;
  let installing = false;

  /** "Later" hides one version's banner for a day; a newer version shows at once. */
  function postponed(version) {
    try {
      const later = JSON.parse(localStorage.getItem(LATER_KEY) || "{}");
      return later.version === version && Date.now() - later.at < DAY_MS;
    } catch {
      return false;
    }
  }

  /** Look for a newer version. Throws when the check itself fails (e.g. offline). */
  async function check() {
    const found = await window.__TAURI__.updater.check({ timeout: CHECK_TIMEOUT_MS });
    // Free the previous result, which the plugin keeps on the Rust side.
    await update?.close().catch(() => {});
    update = found;
    return found;
  }

  function showBanner() {
    text.textContent = `Subomatic ${update.version} is available.`;
    banner.classList.remove("hidden");
  }

  /** The automatic check: silent unless there is something to install. */
  async function autoCheck() {
    if (installing) return;
    try {
      if ((await check()) && !postponed(update.version)) showBanner();
    } catch {
      // Offline or GitHub unreachable: the next check will do.
    }
  }

  checkButton.addEventListener("click", async () => {
    checkButton.disabled = true;
    checkResult.textContent = "Checking…";
    try {
      if (await check()) {
        showBanner();
        checkResult.textContent = "";
      } else {
        checkResult.textContent = "You have the latest version.";
      }
    } catch {
      checkResult.textContent = "Couldn’t check. Are you online?";
    } finally {
      checkButton.disabled = installing;
    }
  });

  laterButton.addEventListener("click", () => {
    localStorage.setItem(LATER_KEY, JSON.stringify({ version: update.version, at: Date.now() }));
    banner.classList.add("hidden");
  });

  installButton.addEventListener("click", async () => {
    // `runButton` is app.js's Sync button, disabled while a sync is running.
    // Restarting then would throw the work away.
    if (runButton.disabled) {
      text.textContent = "Let the current sync finish first.";
      return;
    }
    installing = true;
    for (const b of [installButton, laterButton, checkButton, runButton]) b.disabled = true;
    let total = 0;
    let received = 0;
    text.textContent = "Downloading…";
    try {
      await update.downloadAndInstall(({ event, data }) => {
        if (event === "Started") {
          total = data.contentLength ?? 0;
        } else if (event === "Progress") {
          received += data.chunkLength;
          if (total) text.textContent = `Downloading… ${Math.round((received / total) * 100)}%`;
        } else if (event === "Finished") {
          text.textContent = "Installing…";
        }
      });
      await window.__TAURI__.core.invoke("restart_app");
    } catch (error) {
      text.textContent = `The update failed: ${error?.message ?? error}`;
      installing = false;
      for (const b of [installButton, laterButton, checkButton, runButton]) b.disabled = false;
    }
  });

  window.__TAURI__.app.getVersion().then((v) => {
    versionEl.textContent = `Version ${v}`;
  });
  autoCheck();
  setInterval(autoCheck, DAY_MS);
})();
