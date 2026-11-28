// Presentation only: a local, reversible favicon outline; never edit document.title.
import type { GroupColor } from "../background/state.ts";
import { drawTabIcon, safeIconSource } from "../shared/tab-marker.ts";

export function installTabMarker(): void {
  let color: GroupColor | null = null;
  let observer: MutationObserver | null = null;
  let decoration: HTMLLinkElement | null = null;
  let painted = "";
  let pending = "";
  let generation = 0;
  let request = 0;
  let scheduled = false;

  function clear(): void {
    generation++;
    pending = "";
    painted = "";
    decoration?.remove();
    decoration = null;
  }

  function source(): string | null {
    const icons = Array.from(document.head?.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]') ?? []).filter(l => l !== decoration);
    // Respect sites with cross-origin icons rather than trying to fetch them through another identity.
    return safeIconSource(icons.at(-1)?.href ?? "/favicon.ico", location.href);
  }

  async function paint(): Promise<void> {
    if (!color || !document.head) return;
    const src = source();
    if (!src) { clear(); return; }
    const currentColor = color;
    const key = currentColor + "|" + src;
    if ((key === painted && decoration?.isConnected) || key === pending) return;
    const rev = ++generation;
    pending = key;
    try {
      const image = new Image();
      image.src = src;
      await image.decode();
      if (rev !== generation || color !== currentColor || source() !== src) return;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      drawTabIcon(ctx, image, image.naturalWidth, image.naturalHeight, currentColor);
      const href = canvas.toDataURL("image/png");
      if (!decoration) {
        decoration = document.createElement("link");
        decoration.rel = "icon";
        decoration.type = "image/png";
        decoration.sizes.add("32x32");
        decoration.dataset.containerOutline = "";
      }
      decoration.href = href;
      document.head.append(decoration);
      painted = key;
    } catch {
      // Canvas may be tainted or the icon blocked. Keep the original icon and native group.
      if (rev === generation) { clear(); painted = key; }
    } finally {
      if (rev === generation) pending = "";
    }
  }

  function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; void paint(); });
  }

  async function refresh(): Promise<void> {
    const rev = ++request;
    const next = await chrome.runtime.sendMessage({ type: "mac:tab-marker" }).catch(() => null) as GroupColor | null;
    if (rev !== request) return;
    if (color !== next) clear();
    color = next;
    if (!color) { observer?.disconnect(); observer = null; return; }
    if (!observer && document.head) {
      observer = new MutationObserver((records) => {
        if (records.some(r => r.type === "attributes" ? r.target !== decoration :
          [...r.addedNodes, ...r.removedNodes].some(n => n !== decoration && n instanceof HTMLLinkElement))) schedule();
      });
      observer.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["href", "rel", "sizes"] });
    }
    schedule();
  }
  chrome.runtime.onMessage.addListener((msg: { type?: string }) => {
    if (msg.type === "mac:refresh-tab-marker") void refresh();
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void refresh(), { once: true });
  else void refresh();
}
