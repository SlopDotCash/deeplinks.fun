import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";

async function connect(url) {
  const channel = new WebSocket(url);
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      channel.close();
      reject(new Error("Loopback inspector did not open"));
    }, 5000);
    channel.addEventListener("open", () => {
      clearTimeout(timeout);
      resolve();
    }, { once: true });
    channel.addEventListener("error", () => {
      clearTimeout(timeout);
      reject(new Error("Loopback inspector failed"));
    }, { once: true });
  });

  let index = 0;
  return {
    close: () => channel.close(),
    request: (method, params) => new Promise((resolve, reject) => {
      const id = ++index;
      const timeout = setTimeout(() => {
        channel.removeEventListener("message", handleResponse);
        reject(new Error(`${method} timed out`));
      }, 4000);

      function handleResponse(event) {
        const response = JSON.parse(event.data);
        if (response.id !== id) return;
        clearTimeout(timeout);
        channel.removeEventListener("message", handleResponse);
        if (response.error) reject(new Error(response.error.message));
        else resolve(response.result);
      }

      channel.addEventListener("message", handleResponse);
      channel.send(JSON.stringify({ id, method, params }));
    }),
  };
}

function readUi() {
  const visible = (node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0 && getComputedStyle(node).visibility !== "hidden";
  };
  const names = new Set();
  for (const node of document.querySelectorAll("button, [role=button], a, vscode-button")) {
    if (!visible(node)) continue;
    const label = (node.innerText || node.getAttribute("aria-label") || "").trim();
    if (label && label.length < 150) names.add(label);
  }
  const candidates = Array.from(document.querySelectorAll("button, [role=button], a, vscode-button"));
  const start = candidates.filter((node) => visible(node) &&
    (node.innerText || node.getAttribute("aria-label") || "").trim() === "Get Started");
  const point = start.length === 1 && start[0].getBoundingClientRect();
  const status = Array.from(document.querySelectorAll(".statusbar-item"))
    .filter(visible).map((node) => node.innerText?.trim()).filter(Boolean);
  const editorText = Array.from(document.querySelectorAll(".monaco-editor .view-line"))
    .filter(visible).map((node) => (node.innerText || "").replace(/\u00a0/g, " "));
  return {
    title: document.title,
    status,
    editorText,
    text: document.body?.innerText.trim().slice(0, 1400),
    buttons: [...names].slice(0, 35),
    getStarted: point ? { x: point.x + point.width / 2, y: point.y + point.height / 2 } : null,
  };
}

export async function inspectEditor({ port, pathRoot, marker, position, allowGetStarted }) {
  const safePath = pathToFileURL(pathRoot + "/").pathname;
  const isOwnedAsset = (value) => {
    try {
      const url = new URL(value);
      const inInstall = url.pathname.startsWith(safePath);
      return inInstall && (url.protocol === "file:" ||
        (url.protocol === "vscode-file:" && url.hostname === "vscode-app"));
    } catch {
      return false;
    }
  };
  const stats = { clickedGetStarted: false, clickedTerms: false, clickedSignIn: false };
  const listen = `http://127.0.0.1:${port}/json/list`;
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(listen, { signal: AbortSignal.timeout(4000) }).catch(() => null);
    const targets = response ? await response.json() : [];
    stats.windowTitles = targets.filter(({ url }) => isOwnedAsset(url)).map(({ title, url }) => ({
      title, asset: new URL(url).pathname.replace(safePath, ""),
    }));
    for (const target of targets) {
      if (target.type !== "page" || !isOwnedAsset(target.url) || !target.webSocketDebuggerUrl) continue;
      const debuggerUrl = new URL(target.webSocketDebuggerUrl);
      if (debuggerUrl.protocol !== "ws:" || debuggerUrl.hostname !== "127.0.0.1" || Number(debuggerUrl.port) !== port) continue;
      const client = await connect(debuggerUrl);
      try {
        const { result } = await client.request("Runtime.evaluate", {
          expression: `(${readUi.toString()})()`, returnByValue: true,
        });
        const state = result.value;
        if (!state) continue;
        stats.lastObserved = state;
        const welcome = state.text?.includes("Welcome to Antigravity IDE");
        if (allowGetStarted && !stats.clickedGetStarted && welcome && state.getStarted &&
          !state.buttons.some((label) => /sign.?in|accept|agree/i.test(label))) {
          stats.welcome = state;
          const coordinates = { ...state.getStarted, button: "left", clickCount: 1 };
          await client.request("Input.dispatchMouseEvent", { type: "mousePressed", ...coordinates });
          await client.request("Input.dispatchMouseEvent", { type: "mouseReleased", ...coordinates });
          stats.clickedGetStarted = true;
        }
        if (!welcome && state.editorText.some((line) => line.includes(marker)) &&
          state.status.includes(position) && state.text?.includes("Restricted Mode")) {
          return { ...stats, matched: true, final: state, targetId: target.id };
        }
      } finally {
        client.close();
      }
    }
    await pause(750);
  }
  return { ...stats, matched: false };
}
