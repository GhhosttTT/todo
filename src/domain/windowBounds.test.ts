import { describe, expect, it } from 'vitest';
import { calculateSafeBounds } from './windowBounds';

const primary = { id: 'primary', workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const secondary = { id: 'secondary', workArea: { x: 1920, y: 0, width: 1920, height: 1040 } };

describe('calculateSafeBounds', () => {
  it('keeps a window on its saved display when that display still exists', () => {
    expect(calculateSafeBounds({
      bounds: { x: 2100, y: 120, width: 900, height: 620, displayId: 'secondary' },
      layoutMode: 'expanded',
      displays: [primary, secondary],
      primaryDisplay: primary,
    })).toMatchObject({ x: 2100, y: 120, width: 900, height: 620, displayId: 'secondary' });
  });

  it('moves an off-screen window back to the primary display when the saved display is gone', () => {
    expect(calculateSafeBounds({
      bounds: { x: 2600, y: 400, width: 900, height: 620, displayId: 'secondary' },
      layoutMode: 'expanded',
      displays: [primary],
      primaryDisplay: primary,
    })).toMatchObject({ x: 1020, y: 400, width: 900, height: 620, displayId: 'primary' });
  });

  it('uses the display that currently contains the window when there is no saved display id', () => {
    expect(calculateSafeBounds({
      bounds: { x: 2400, y: 80, width: 900, height: 620 },
      layoutMode: 'expanded',
      displays: [primary, secondary],
      primaryDisplay: primary,
    })).toMatchObject({ x: 2400, y: 80, displayId: 'secondary' });
  });
});
