// UI only. Never changes cookies, storage, favicon or navigation.
import type { GroupColor } from "../background/state.ts";
import { markerTitle } from "../shared/tab-marker.ts";

export function installTabMarker(): void {
  let color: GroupColor | null = null;
  let original = document.title;
  let rendered: string | null = null;
  let revision = 0;
  let observer: MutationObserver | null = null;

  function paint(): void {
    const current = document.title;
    if (current !== rendered) original = current;
    const next = markerTitle(original, color);
    rendered = next;
    if (current !== next) document.title = next;
  }

  async function refresh(): Promise<void> {
    const request = ++revision;
    const next = await chrome.runtime.sendMessage({ type: "mac:tab-marker" }).catch(() => null) as GroupColor | null;
    if (request !== revision) return;
    color = next;
    if (!color) {
      observer?.disconnect();
      observer = null;
      // Only undo our own title; never overwrite a newer title from the site.
      if (rendered !== null && document.title === rendered) document.title = original;
      rendered = null;
      return;
    }
    if (!observer && document.head) {
      observer = new MutationObserver(paint);
      observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    }
    paint();
  }

  chrome.runtime.onMessage.addListener((msg: { type?: string }) => {
    if (msg.type === "mac:refresh-tab-marker") void refresh();
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void refresh(), { once: true });
  else void refresh();
}
