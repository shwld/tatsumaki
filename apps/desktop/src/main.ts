import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import {
  type BrowserLogin,
  exchangeScript,
  finishBrowserLogin,
  googleSignInReturnTo,
  startBrowserLogin,
} from "./browser-login";
import { ConfigStore, validateHttpsUrl } from "./config-store";
import { DesktopIpcServer } from "./desktop-ipc";

const configStore = new ConfigStore();

let hostWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let allowedOrigin = "";
let desktopIpcServer: DesktopIpcServer | null = null;
let cancelPendingLoad: (() => void) | null = null;
let browserLogin: BrowserLogin | null = null;

function isAllowedNavigation(url: string): boolean {
  try {
    const parsed = new URL(url);
    const allowed = new URL(allowedOrigin);
    if (parsed.origin === allowed.origin) return true;
    if (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".cloudflareaccess.com")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function lockWebContentsNavigation(webContents: Electron.WebContents): void {
  webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedNavigation(url)) return { action: "allow" };
    void shell.openExternal(url);
    return { action: "deny" };
  });

  webContents.on("will-navigate", (event, url) => {
    const returnTo = googleSignInReturnTo(url, allowedOrigin);
    if (returnTo !== null) {
      event.preventDefault();
      void logInWithBrowser(webContents, returnTo);
      return;
    }
    if (!isAllowedNavigation(url)) {
      event.preventDefault();
    }
  });
}

async function logInWithBrowser(
  contents: Electron.WebContents,
  returnTo: string,
): Promise<void> {
  const origin = allowedOrigin;
  // 押し直したら、前の待ち受けはやめる。
  browserLogin?.cancel();
  try {
    const login = await startBrowserLogin(origin);
    browserLogin = login;
    await shell.openExternal(login.startUrl);
    const result = await login.result;
    if (!result) return;
    await finishBrowserLogin({
      // 待つ間に接続先や画面が変わったら、そこには値を渡さず移動もしない。
      isCurrent: () =>
        browserLogin === login &&
        allowedOrigin === origin &&
        !contents.isDestroyed() &&
        new URL(contents.getURL()).origin === origin,
      exchange: () =>
        contents.executeJavaScript(exchangeScript(origin, result)),
      open: async () => {
        await contents.loadURL(new URL(returnTo, origin).toString());
        BrowserWindow.fromWebContents(contents)?.focus();
      },
    });
  } catch (error) {
    console.error("browser sign-in failed", error);
    const japanese = app.getLocale().startsWith("ja");
    dialog.showErrorBox(
      "tatsumaki",
      japanese
        ? "ログインできませんでした。もう一度お試しください。"
        : "Sign-in failed. Please try again.",
    );
  }
}

function sendToHost(channel: string, payload: unknown): void {
  if (!hostWindow || hostWindow.webContents.isDestroyed()) return;
  hostWindow.webContents.send(channel, payload);
}

/** Resolves false when the user chooses to stay on the current page. */
function loadHostUrl(baseUrl: string): Promise<boolean> {
  const normalized = validateHttpsUrl(baseUrl).toString();
  const previousOrigin = allowedOrigin;
  allowedOrigin = new URL(normalized).origin;
  // 接続先を変えたら、前の接続先のログインは続けない。
  if (allowedOrigin !== previousOrigin) {
    browserLogin?.cancel();
    browserLogin = null;
  }
  const contents = hostWindow?.webContents;
  if (!contents) return Promise.resolve(true);

  return new Promise((resolve) => {
    const cancel = () => {
      cancelPendingLoad = null;
      allowedOrigin = previousOrigin;
      resolve(false);
    };
    cancelPendingLoad = cancel;
    const finish = () => {
      if (cancelPendingLoad === cancel) cancelPendingLoad = null;
      resolve(true);
    };
    void contents.loadURL(normalized).then(finish, finish);
  });
}

// Electron ignores a page's beforeunload warning unless the app asks itself.
function confirmBeforeUnload(window: BrowserWindow): void {
  window.webContents.on("will-prevent-unload", (event) => {
    const japanese = app.getLocale().startsWith("ja");
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning",
      message: japanese
        ? "保存していない変更があります。このまま閉じますか？"
        : "There are unsaved changes. Leave anyway?",
      buttons: japanese ? ["閉じる", "キャンセル"] : ["Leave", "Cancel"],
      defaultId: 1,
      cancelId: 1,
    });
    if (choice === 0) event.preventDefault();
    else cancelPendingLoad?.();
  });
}

function createHostWindow(): void {
  const config = configStore.load();
  allowedOrigin = new URL(config.baseUrl).origin;

  hostWindow = new BrowserWindow({
    width: 1320,
    height: 900,
    title: "tatsumaki Desktop",
    webPreferences: {
      preload: join(__dirname, "host-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  hostWindow.on("closed", () => {
    hostWindow = null;
  });

  lockWebContentsNavigation(hostWindow.webContents);
  confirmBeforeUnload(hostWindow);
  void hostWindow.webContents.loadURL(config.baseUrl);
}

function createSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 520,
    height: 240,
    title: "tatsumaki Desktop Settings",
    parent: hostWindow ?? undefined,
    modal: Boolean(hostWindow),
    resizable: false,
    minimizable: false,
    maximizable: false,
    webPreferences: {
      preload: join(__dirname, "settings-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });

  void settingsWindow.loadFile(join(__dirname, "../static/settings.html"));
}

function setApplicationMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Settings...",
          accelerator: "CmdOrCtrl+,",
          click: () => createSettingsWindow(),
        },
        {
          label: "Reload Viewer",
          accelerator: "CmdOrCtrl+R",
          click: () => hostWindow?.webContents.reload(),
        },
        { type: "separator" },
        process.platform === "darwin" ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerSettingsIpc(): void {
  ipcMain.handle("settings:get-config", () => configStore.load());
  ipcMain.handle("settings:set-base-url", async (_, baseUrl: string) => {
    const normalized = validateHttpsUrl(baseUrl).toString();
    const previous = configStore.load();
    configStore.save({ ...previous, baseUrl: normalized });
    if (await loadHostUrl(normalized)) return configStore.load();

    const restored = configStore.save({
      ...configStore.load(),
      baseUrl: previous.baseUrl,
    });
    return { ...restored, cancelled: true };
  });
}

app.whenReady().then(() => {
  registerSettingsIpc();
  setApplicationMenu();
  createHostWindow();

  const current = configStore.load();
  const desktopIpcAuthToken =
    current.desktopIpcAuthToken.trim().length > 0
      ? current.desktopIpcAuthToken
      : randomBytes(24).toString("hex");
  if (desktopIpcAuthToken !== current.desktopIpcAuthToken) {
    configStore.save({
      ...current,
      desktopIpcAuthToken,
    });
  }

  desktopIpcServer = new DesktopIpcServer((message) => {
    sendToHost("desktop-ipc:refetch", {
      requestId: message.requestId,
      type: message.type,
      payload: message.payload,
    });
  }, desktopIpcAuthToken);
  void desktopIpcServer
    .start()
    .then((ipcState) => {
      const next = configStore.load();
      configStore.save({
        ...next,
        desktopIpcEndpoint: ipcState.endpoint,
        desktopIpcProtocolVersion: ipcState.protocolVersion,
        desktopIpcAuthToken,
      });
    })
    .catch((error: Error) => {
      console.error(
        error?.message ??
          "desktop IPC failed to start; desktop refetch is unavailable",
      );
    });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createHostWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// Not "before-quit": a quit that the user cancels must keep the server running.
app.on("will-quit", () => {
  void desktopIpcServer?.stop();
});
