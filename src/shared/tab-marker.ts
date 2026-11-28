import type { GroupColor } from "../background/state.ts";

export const TAB_COLORS: Record<GroupColor, string> = {
  grey: "#9aa0a6", blue: "#4285f4", red: "#ea4335", yellow: "#e0a600", green: "#34a853",
  pink: "#e85aa7", purple: "#a142f4", cyan: "#00acc1", orange: "#ff8b26",
};

/** No cross-origin requests, credentialed URLs, or remote icon proxies. */
export function safeIconSource(value: string, page: string): string | null {
  try {
    const url = new URL(value, page);
    if (url.protocol === "data:" && /^data:image\//i.test(value)) return value;
    return /^https?:$/.test(url.protocol) && url.origin === new URL(page).origin && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function drawTabIcon(ctx: CanvasRenderingContext2D, icon: CanvasImageSource | null, width: number, height: number, color: GroupColor): void {
  ctx.clearRect(0, 0, 32, 32);
  ctx.strokeStyle = TAB_COLORS[color];
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(2, 2, 28, 28, 7);
  ctx.stroke();
  if (icon && width > 0 && height > 0) {
    const scale = 20 / Math.max(width, height);
    ctx.drawImage(icon, (32 - width * scale) / 2, (32 - height * scale) / 2, width * scale, height * scale);
  }
}
