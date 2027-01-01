import type { CSSProperties } from "react";

const POPOVER_GAP = 10;
const VIEWPORT_MARGIN = 8;
const DEFAULT_POPOVER_HEIGHT = 180;

export function popoverStyle(
  rect: { left: number; right: number; top: number; bottom: number },
  placement: "bottom" | "top",
  width: number,
  height = DEFAULT_POPOVER_HEIGHT,
): CSSProperties {
  const left = Math.min(
    Math.max(VIEWPORT_MARGIN, rect.right - width),
    Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN),
  );
  const spaceAbove = rect.top - POPOVER_GAP - VIEWPORT_MARGIN;
  const spaceBelow = window.innerHeight - rect.bottom - POPOVER_GAP - VIEWPORT_MARGIN;
  const resolved =
    placement === "top"
      ? spaceAbove < height && spaceBelow > spaceAbove
        ? "bottom"
        : "top"
      : spaceBelow < height && spaceAbove > spaceBelow
        ? "top"
        : "bottom";
  return resolved === "top"
    ? {
        position: "fixed",
        left,
        bottom: window.innerHeight - rect.top + POPOVER_GAP,
        width,
        zIndex: 97,
      }
    : { position: "fixed", left, top: rect.bottom + POPOVER_GAP, width, zIndex: 97 };
}
