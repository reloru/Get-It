/**
 * The panel the bookmarklet injects. Shows what the scan found, lets you pick,
 * and downloads. Everything renders in a closed shadow root so the host page's
 * CSS cannot touch it and ours cannot leak out.
 */

import type { MediaItem } from "../shared/media";
import { scanDocument, type ScanPayload } from "./scan";

export type OverlayConfig = {
  /** Worker origin, e.g. https://get-it.you.workers.dev. Empty = direct only. */
  origin?: string;
  /** Access token for the Worker's /api routes. */
  token?: string;
};

const CSS = `
:host{all:initial}
*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.panel{position:fixed;inset:auto 12px 12px auto;width:min(420px,calc(100vw - 24px));max-height:min(70vh,720px);
 display:flex;flex-direction:column;background:#141416;color:#f3f1ec;border:1px solid #2a2a2e;
 border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.55);z-index:2147483647;overflow:hidden}
.head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #2a2a2e;flex:0 0 auto}
.title{font-size:14px;font-weight:600;flex:1}
.sub{font-size:11px;color:#8e8d88;font-weight:400}
button{font:inherit;cursor:pointer;border:0;border-radius:10px;padding:7px 11px;font-size:12px;
 background:#26262a;color:#f3f1ec}
button:hover{background:#32323a}
button.primary{background:#e8e2d6;color:#0b0b0c;font-weight:600}
button.icon{background:transparent;color:#8e8d88;padding:4px 7px;font-size:16px;line-height:1}
.bar{display:flex;gap:6px;padding:9px 14px;border-bottom:1px solid #2a2a2e;flex-wrap:wrap;align-items:center;flex:0 0 auto}
.chip{background:#1c1c1f;color:#8e8d88;font-size:11px;padding:5px 9px;border-radius:999px}
.chip.on{background:#e8e2d6;color:#0b0b0c;font-weight:600}
.list{overflow-y:auto;padding:8px;display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;flex:1 1 auto}
.tile{position:relative;border:1px solid #2a2a2e;border-radius:12px;overflow:hidden;background:#0b0b0c;cursor:pointer}
.tile.sel{border-color:#e8e2d6;box-shadow:0 0 0 1px #e8e2d6 inset}
.tile img,.tile video{width:100%;height:76px;object-fit:cover;display:block;background:#000}
.ph{height:76px;display:flex;align-items:center;justify-content:center;font-size:22px;color:#6a6965}
.cap{padding:5px 6px;font-size:9.5px;color:#8e8d88;line-height:1.35;word-break:break-all}
.cap b{color:#f3f1ec;font-weight:600;display:block;font-size:10px}
.warn{margin:8px;padding:9px 11px;background:#241f16;border:1px solid #4a3c22;border-radius:12px;
 font-size:11px;color:#c4a574;line-height:1.45}
.foot{padding:10px 14px;border-top:1px solid #2a2a2e;display:flex;gap:6px;align-items:center;flex:0 0 auto}
.count{font-size:11px;color:#8e8d88;flex:1}
.note{grid-column:1/-1;font-size:10px;color:#c4a574;padding:0 4px}
`;

function icon(kind: string) {
  return kind === "video" ? "▶" : kind === "audio" ? "♪" : "▦";
}

export function mount(config: OverlayConfig = {}) {
  const existing = document.getElementById("get-it-overlay");
  if (existing) existing.remove();

  const host = document.createElement("div");
  host.id = "get-it-overlay";
  const root = host.attachShadow({ mode: "closed" });
  document.documentElement.appendChild(host);

  const style = document.createElement("style");
  style.textContent = CSS;
  root.appendChild(style);

  const panel = document.createElement("div");
  panel.className = "panel";
  root.appendChild(panel);

  let payload: ScanPayload = scanDocument(document);
  let filter: "all" | "video" | "audio" | "image" = "all";
  const selected = new Set<string>();

  const shown = () => payload.items.filter((i) => filter === "all" || i.kind === filter);

  function downloadUrl(item: MediaItem): string {
    if (config.origin && config.token && !item.url.startsWith("data:") && !item.url.startsWith("blob:")) {
      const q = new URLSearchParams({
        src: item.url,
        filename: item.filename,
        access_token: config.token,
      });
      if (item.referer) q.set("referer", item.referer);
      return `${config.origin}/api/download?${q}`;
    }
    return item.url;
  }

  async function saveOne(item: MediaItem) {
    const a = document.createElement("a");
    a.download = item.filename;
    a.rel = "noopener";
    // Same-origin and data: URLs can be saved straight from the page.
    if (item.url.startsWith("data:")) {
      a.href = item.url;
      a.click();
      return;
    }
    a.href = downloadUrl(item);
    a.target = "_blank";
    a.click();
  }

  async function saveSelected() {
    const items = payload.items.filter((i) => selected.has(i.id));
    for (const item of items) {
      await saveOne(item);
      // Browsers throttle rapid programmatic downloads.
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  function render() {
    const list = shown();
    panel.innerHTML = "";

    const head = document.createElement("div");
    head.className = "head";
    head.innerHTML = `<div class="title">Get It <span class="sub">${payload.items.length} found</span></div>`;
    const rescan = document.createElement("button");
    rescan.className = "icon";
    rescan.title = "Scan again";
    rescan.textContent = "⟳";
    rescan.onclick = () => {
      payload = scanDocument(document);
      selected.clear();
      render();
    };
    const close = document.createElement("button");
    close.className = "icon";
    close.textContent = "✕";
    close.onclick = () => host.remove();
    head.append(rescan, close);
    panel.appendChild(head);

    const bar = document.createElement("div");
    bar.className = "bar";
    for (const f of ["all", "video", "image", "audio"] as const) {
      const n = f === "all" ? payload.items.length : payload.items.filter((i) => i.kind === f).length;
      if (!n && f !== "all") continue;
      const b = document.createElement("button");
      b.className = `chip${filter === f ? " on" : ""}`;
      b.textContent = `${f} ${n}`;
      b.onclick = () => {
        filter = f;
        render();
      };
      bar.appendChild(b);
    }
    const all = document.createElement("button");
    all.textContent = selected.size === list.length && list.length ? "None" : "All";
    all.onclick = () => {
      if (selected.size === list.length) selected.clear();
      else list.forEach((i) => selected.add(i.id));
      render();
    };
    bar.appendChild(all);
    panel.appendChild(bar);

    const listEl = document.createElement("div");
    listEl.className = "list";
    for (const w of payload.warnings) {
      const d = document.createElement("div");
      d.className = "warn";
      d.style.gridColumn = "1/-1";
      d.textContent = w;
      listEl.appendChild(d);
    }
    for (const item of list) {
      const tile = document.createElement("div");
      tile.className = `tile${selected.has(item.id) ? " sel" : ""}`;
      const media =
        item.kind === "image" && !item.url.startsWith("blob:")
          ? `<img loading="lazy" src="${item.url.replace(/"/g, "&quot;")}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph',textContent:'▦'}))">`
          : `<div class="ph">${icon(item.kind)}</div>`;
      const dims = item.width && item.height ? `${item.width}×${item.height}` : item.quality;
      tile.innerHTML = `${media}<div class="cap"><b>${item.ext.toUpperCase()} · ${dims}</b>${item.via ?? ""}</div>`;
      if (item.note) {
        const n = document.createElement("div");
        n.className = "note";
        n.textContent = item.note;
        tile.appendChild(n);
      }
      tile.onclick = (e) => {
        if ((e as MouseEvent).altKey) {
          void saveOne(item);
          return;
        }
        if (selected.has(item.id)) selected.delete(item.id);
        else selected.add(item.id);
        render();
      };
      listEl.appendChild(tile);
    }
    panel.appendChild(listEl);

    const foot = document.createElement("div");
    foot.className = "foot";
    const count = document.createElement("div");
    count.className = "count";
    count.textContent = selected.size ? `${selected.size} selected` : "Tap to select · Alt-click to save one";
    const copy = document.createElement("button");
    copy.textContent = "Copy JSON";
    copy.onclick = () => {
      void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy JSON"), 1200);
    };
    const save = document.createElement("button");
    save.className = "primary";
    save.textContent = "Save";
    save.disabled = !selected.size;
    save.onclick = () => void saveSelected();
    foot.append(count, copy, save);
    panel.appendChild(foot);
  }

  render();
  return { payload, unmount: () => host.remove() };
}

declare global {
  interface Window {
    __getIt?: typeof mount;
  }
}

if (typeof window !== "undefined") window.__getIt = mount;
