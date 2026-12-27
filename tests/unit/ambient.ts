const { overlayBox, isTheater } = await import('../../src/scripts/page/components/ambient');

describe('ambient light', () => {
  test('the glow sits exactly behind the player, relative to its parent', () => {
    const parent = { left: 100, top: 50, width: 1600, height: 1200 };
    const player = { left: 340, top: 120, width: 1280, height: 720 };
    expect(overlayBox(parent, player)).toEqual({ left: 240, top: 70, width: 1280, height: 720 });
    expect(overlayBox(parent, player, 0, 300)).toEqual({ left: 240, top: 370, width: 1280, height: 720 });
    // with a spread it reaches beyond every edge by that share of the player's size
    expect(overlayBox(parent, player, 0, 0, 0.1)).toEqual({ left: 112, top: -2, width: 1536, height: 864 });
  });

  test('theater mode (player as wide as the tab) leaves no room for it', () => {
    expect(isTheater({ left: 0, top: 0, width: 2560, height: 1440 }, 2560)).toBe(true);
    expect(isTheater({ left: 0, top: 0, width: 2559, height: 1440 }, 2560)).toBe(true);
    expect(isTheater({ left: 355, top: 128, width: 1812, height: 1019 }, 2560)).toBe(false);
  });
});
