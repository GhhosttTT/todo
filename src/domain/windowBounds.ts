import type { LayoutMode, WindowBounds } from '../types';
import { minDimensionsForLayout } from './layout';

export interface DisplayArea {
  id: string;
  workArea: { x: number; y: number; width: number; height: number };
}

export interface SafeBoundsOptions {
  bounds: WindowBounds;
  layoutMode: LayoutMode;
  displays: DisplayArea[];
  primaryDisplay: DisplayArea;
}

function overlapArea(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): number {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return width * height;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function calculateSafeBounds({ bounds, layoutMode, displays, primaryDisplay }: SafeBoundsOptions): WindowBounds {
  const allDisplays = displays.length ? displays : [primaryDisplay];
  const preferred = bounds.displayId ? allDisplays.find(({ id }) => id === bounds.displayId) : undefined;
  const currentOverlap = allDisplays
    .map((display) => ({ display, area: overlapArea(bounds, display.workArea) }))
    .sort((left, right) => right.area - left.area)[0];
  const target = preferred ?? (currentOverlap?.area ? currentOverlap.display : primaryDisplay);
  const area = target.workArea;
  const minimum = minDimensionsForLayout(layoutMode);
  const width = Math.min(Math.max(bounds.width, minimum.width), area.width);
  const height = Math.min(Math.max(bounds.height, minimum.height), area.height);

  return {
    x: clamp(bounds.x, area.x, area.x + area.width - width),
    y: clamp(bounds.y, area.y, area.y + area.height - height),
    width,
    height,
    displayId: target.id,
  };
}
