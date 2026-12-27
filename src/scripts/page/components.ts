
export type PlayerComponentSetting = {
  enabled?: boolean,
  position?: number, // positive = left, negative = right
};

export const builtin = [
  'queue-prev',
  'toggle-play-button',
  'queue-next',
  'volume-toggle-button',
  'time',
  'auto-play-switch',
  'subtitles-toggle-button',
  'settings-button',
  'chromecast-button',
  'picture-in-picture-button',
  'theater-mode-button',
  'fullscreen-mode-button',
] as const;
export const ours = [
  'speeddial',
] as const;
type Comp = (typeof builtin | typeof ours)[number];
export type Settings = Record<Comp, PlayerComponentSetting>;

export const defaultPositions: Record<Comp, number> = {
  'toggle-play-button': 1,
  'volume-toggle-button': 3,
  'auto-play-switch': -7,
  'subtitles-toggle-button': -6,
  'settings-button': -5,
  'chromecast-button': -4,
  'picture-in-picture-button': -3,
  'theater-mode-button': -2,
  'fullscreen-mode-button': -1,
  'queue-prev': 0,
  'queue-next': 2,
  'time': 4,
  'speeddial': -8,
};
export const toSorted = (settings: Partial<Settings>, includeDisabled = false) => [ ...builtin, ...ours ]
  .filter(c => includeDisabled || (settings[c]?.enabled ?? true))
  .sort((a, b) => (settings[a]?.position ?? defaultPositions[a]) - (settings[b]?.position ?? defaultPositions[b]));
export const minMaxPos = (settings: Partial<Settings>, includeDisabled = false) => [ ...builtin, ...ours ]
  .filter(c => includeDisabled || (settings[c]?.enabled ?? true))
  .reduce((acc, c) => {
    const cur = (settings[c]?.position ?? defaultPositions[c]);
    const n = { ...acc };
    if (cur < acc.min) n.min = cur;
    if (cur > acc.max) n.max = cur;
    return n;
  }, { min: 0, max: 0 });
export const slot = <S, T>(name: Comp, comp: PlayerComponentSetting, left: S, right: T): S | T => (comp?.position ?? defaultPositions[name]) < 0 ? right : left;
export const setDefaultIds = () => {
  const left = document.querySelectorAll('#video-controls > :last-child > :first-child > *');
  const right = document.querySelectorAll('#video-controls > :last-child > :nth-child(2) > *');
  console.dev.debug('Player elements left', left, 'right', right);
  if (left.length != 3 && left.length != 5)
    throw new Error(`Expected 3 or 5 buttons on left, got ${left.length}`);
  const hasChromecast = !!document.querySelector('#video-controls [aria-label="Chromecast"]');
  const hasTheaterMode = !!document.querySelector('#video-controls [data-shortcuts$=",t"i]');
  const hasPictureInPicture = !!document.exitPictureInPicture;
  const expected = 7 - (hasChromecast ? 0 : 1) - (hasTheaterMode ? 0 : 1) - (hasPictureInPicture ? 0 : 1);
  if (right.length != expected && right.length != expected - 1)
    throw new Error(`Expected ${expected} or ${expected - 1} buttons on right, got ${right.length} (Chromecast? ${hasChromecast}, Theater Mode? ${hasTheaterMode}, PiP? ${hasPictureInPicture})`);
  const expectNoSubtitle = right.length !== expected;
  console.dev.log(`Got ${right.length} buttons on right (Chromecast? ${hasChromecast}, Theater Mode? ${hasTheaterMode}, PiP? ${hasPictureInPicture}) -> subtitle? ${!expectNoSubtitle}`);
  const givenLeft = builtin.slice(0, 5)
    .filter(left.length === 3 ? e => e.indexOf('queue') < 0 : () => true);
  const givenRight = builtin.slice(5)
    .filter(hasChromecast ? () => true : e => e != 'chromecast-button')
    .filter(hasTheaterMode ? () => true : e => e != 'theater-mode-button')
    .filter(hasPictureInPicture ? () => true : e => e != 'picture-in-picture-button')
    .filter(expectNoSubtitle ? e => e != 'subtitles-toggle-button' : () => true);
  if (givenLeft.length != left.length)
    throw new Error(`Logic error (left), found ${left.length} expected ${givenLeft.length}`);
  if (givenRight.length != right.length)
    throw new Error(`Logic error (right), found ${right.length} expected ${givenRight.length}`);
  for (let i = 0; i < left.length; ++i)
    (left[i].querySelector('button') || left[i]).id = givenLeft[i];
  for (let i = 0; i < right.length; ++i)
    (right[i].querySelector('button') || right[i]).id = givenRight[i];
};
