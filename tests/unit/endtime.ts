const { remainingSeconds, endTime, endTimeText, formatClock } = await import('../../src/scripts/page/components/endtime');

describe('time of completion', () => {
  const now = new Date(2024, 0, 1, 20, 0, 0).getTime();

  test('remaining time accounts for the playback rate', () => {
    expect(remainingSeconds({ duration: 600, currentTime: 0, playbackRate: 1 })).toBe(600);
    expect(remainingSeconds({ duration: 600, currentTime: 300, playbackRate: 1 })).toBe(300);
    expect(remainingSeconds({ duration: 600, currentTime: 0, playbackRate: 2 })).toBe(300);
    expect(remainingSeconds({ duration: 600, currentTime: 150, playbackRate: 1.5 })).toBe(300);
    expect(remainingSeconds({ duration: 600, currentTime: 700, playbackRate: 1 })).toBe(0);
  });

  test('unknown duration or invalid rate gives no end time', () => {
    expect(remainingSeconds({ duration: NaN, currentTime: 0, playbackRate: 1 })).toBeNull();
    expect(remainingSeconds({ duration: Infinity, currentTime: 0, playbackRate: 1 })).toBeNull();
    expect(remainingSeconds({ duration: 0, currentTime: 0, playbackRate: 1 })).toBeNull();
    expect(remainingSeconds({ duration: 600, currentTime: 0, playbackRate: 0 })).toBeNull();
    expect(endTime({ duration: NaN, currentTime: 0, playbackRate: 1 }, now)).toBeNull();
    expect(endTimeText({ duration: NaN, currentTime: 0, playbackRate: 1 }, 'Ends at', now)).toBeNull();
  });

  test('end time is now plus the remaining wall-clock time', () => {
    expect(endTime({ duration: 3600, currentTime: 0, playbackRate: 2 }, now)).toEqual(new Date(2024, 0, 1, 20, 30, 0));
    expect(endTime({ duration: 5400, currentTime: 1800, playbackRate: 1 }, now)).toEqual(new Date(2024, 0, 1, 21, 0, 0));
  });

  test('text uses the label and the formatted clock time', () => {
    const end = new Date(2024, 0, 1, 20, 30, 0);
    expect(endTimeText({ duration: 3600, currentTime: 0, playbackRate: 2 }, 'Ends at', now)).toBe(`Ends at ${formatClock(end)}`);
  });
});
