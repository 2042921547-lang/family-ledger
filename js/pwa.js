const pwaState = {
  installable: false,
  installed: false,
  online: typeof navigator !== "undefined" ? navigator.onLine : true,
  registration: null,
  deferredPrompt: null,
};

let callbacks = {};

function notify(name, detail) {
  callbacks[name]?.(detail);
}

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

export function getPWAState() {
  return {
    ...pwaState,
    installed: isStandalone(),
    registration: undefined,
    deferredPrompt: undefined,
  };
}

export async function initPWA(options = {}) {
  callbacks = options;
  pwaState.installed = isStandalone();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    pwaState.deferredPrompt = event;
    pwaState.installable = true;
    notify("installAvailable");
  });

  window.addEventListener("appinstalled", () => {
    pwaState.installable = false;
    pwaState.installed = true;
    pwaState.deferredPrompt = null;
    notify("installed");
  });

  window.addEventListener("online", () => {
    pwaState.online = true;
    notify("connection", true);
  });

  window.addEventListener("offline", () => {
    pwaState.online = false;
    notify("connection", false);
  });

  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.register("./service-worker.js", {
        scope: "./",
      });
      pwaState.registration = registration;
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            notify("updateAvailable", registration);
          }
        });
      });
    } catch (error) {
      console.warn("Service worker registration failed", error);
      notify("error", error);
    }
  }

  try {
    await navigator.storage?.persist?.();
  } catch (error) {
    console.warn("Persistent storage request failed", error);
  }
  return pwaState.registration;
}

export async function promptPWAInstall() {
  if (!pwaState.deferredPrompt) {
    return { outcome: "unavailable" };
  }
  pwaState.deferredPrompt.prompt();
  const choice = await pwaState.deferredPrompt.userChoice;
  pwaState.deferredPrompt = null;
  pwaState.installable = false;
  return choice;
}

export async function getStorageEstimate() {
  if (!navigator.storage?.estimate) return null;
  try {
    return await navigator.storage.estimate();
  } catch {
    return null;
  }
}
