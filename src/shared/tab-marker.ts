import type { GroupColor } from "../background/state.ts";

export const TAB_MARKERS: Record<GroupColor, string> = {
  grey: "⬜", blue: "🟦", red: "🟥", yellow: "🟨", green: "🟩",
  pink: "🩷", purple: "🟪", cyan: "🔹", orange: "🟧",
};

export function markerTitle(title: string, color: GroupColor | null): string {
  return color && title ? TAB_MARKERS[color] + " " + title : title;
}
