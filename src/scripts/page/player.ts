import type { History } from 'history';
import { Settings, builtin as builtinComponents, slot as componentSlot, toSorted as componentsSorted, ours as oursComponents, setDefaultIds } from './components';
import { AmbientLight } from './components/ambient';
import { endTimeText } from './components/endtime';
import { findTime } from './components/htmlhelper';
import createSpeedDial from './components/speeddial';
import attachVolumeText, { toggleVolumeShow } from './components/volume';
import { init as initDispatch, loadPrefix, navigatePrefix } from './dispatcher';
import { Message, QualityType, getFromStorage, notification, onStorageChange, parseTypeObject, replyMessage, sendMessage } from './sharedpage';

export type Player = HTMLVideoElement & { _enhancerInit: boolean; };

const optionsDefaults = {
  playbackChange: 0.1,
  autoplay: false,
  autoplayQueue: false,
  volumeEnabled: false,
  volumeShow: false,
  ambientLight: false,
  volumeChange: 0.1,
  volumeLog: false,
  playerSettings: {} as Partial<Settings>,
  qualityType: QualityType.Off as keyof typeof QualityType,
  preferredQuality: 1080,
};
let options = { ...optionsDefaults };
const ambient = new AmbientLight();
let lastPositon: number | undefined = undefined;
const msgs: Record<string, string> = {};

type Msg = { type: string, name?: string, [key: string]: any; };

export const init = async () => {
  window.addEventListener('message', (e) => {
    const msg = parseTypeObject<Msg>(e.data, true);
    if (msg === null)
      return true; // ignore invalid messages
    if (msg.type.startsWith('enhancer-message-') || msg.type.startsWith('enhancer-event-'))
      return true; // ignore replies and events
    console.dev.debug('[Player] Handling message', msg);

    switch (msg.type) {
      case Message.HISTORY_SETUP: {
        try {
          replyMessage(e, msg.name, setupHistory(), null);
        } catch (err) {
          replyMessage(e, msg.name, null, err);
        }
      } break;
    }
  });

  const {
    playbackChange, autoplay, autoplayQueue, volumeEnabled,
    volumeChange, volumeLog, volumeShow,
  } = options = await getFromStorage(optionsDefaults);
  console.debug('playbackChange:', playbackChange, 'autoplay?', autoplay, 'autoplay in queue?', autoplayQueue,
    '\nvolume scroll?', volumeEnabled, 'change:', volumeChange, 'log?', volumeLog, 'show?', volumeShow);

  document.addEventListener('keydown', keydownHandler, { capture: true });
  document.addEventListener('wheel', wheelHandler, { passive: false });
  document.addEventListener(`${loadPrefix}-video`, initPlayer);
  document.addEventListener(navigatePrefix, () => lastPositon = undefined);
  await initDispatch();

  msgs['playerFrameBack'] = await sendMessage(Message.GET_MESSAGE, { message: 'playerFrameBack' });
  msgs['playerFrameForward'] = await sendMessage(Message.GET_MESSAGE, { message: 'playerFrameForward' });
  msgs['playerSpeed'] = await sendMessage(Message.GET_MESSAGE, { message: 'playerSpeed' });
  msgs['playerCaps'] = await sendMessage(Message.GET_MESSAGE, { message: 'playerCaps' });
  msgs['playerEndsAt'] = await sendMessage(Message.GET_MESSAGE, { message: 'playerEndsAt' });

  onStorageChange(async changed => {
    console.dev.log('Options changed');
    Object.keys(options).forEach(prop => {
      if (prop in changed && 'newValue' in changed[prop]) {
        /* @ts-expect-error for some reason, options[prop] narrows to never... */
        options[prop] = changed[prop].newValue as typeof options[typeof prop];
      }
    });
    const player = findAPlayer();
    if (!player) return;
    player.autoplay = options.autoplay;
    toggleVolumeShow(player, options.volumeShow);
    ambient.toggle(player, options.ambientLight);
    await addPlayerControls(player);
    setPlayerQuality();
  });
};

let initLock = false;
const initPlayer = async () => {
  if (initLock) return;
  initLock = true;

  try {
    const player = await getAPlayer();
    console.dev.log('Initializing player', player);
    if (!player)
      return setTimeout(initPlayer, 100);

    const handlers = getPlayerController();

    await waitForButtonsAndSetIds();

    if (!handlers || !handlers.store)
      return setTimeout(initPlayer, 100);

    player.addEventListener('ended', () => onPlayerEnded(player));
    player.addEventListener('seeked', () => onPlayerSeeked(player));
    handlers?.store.subscribe(e => e.qualityLevels, setPlayerQuality);
    setPlayerQuality();

    const { autoplay, autoplayQueue } = options;
    console.debug('autoplay?', autoplay, 'autoplayQueue?', autoplayQueue);
    await waitForPlayerControls(player);
    while (playerControlLock) {
      console.dev.debug('playerControlLock is held, waiting');
      await new Promise(resolve => setTimeout(resolve, 10)); // ensure addPlayerControls will run
    }
    await addPlayerControls(player);
    ambient.toggle(player, options.ambientLight);
    keepAmbient();
    watchControls();

    const inQueue = !!document.querySelector('[aria-label="queue"i]');
    player.autoplay = autoplay || (autoplayQueue && inQueue);
    try {
      if (player.autoplay) await player.play();
      else player.pause();
    } catch { }

    console.dev.log('Done initializing player', player);
  } finally {
    initLock = false;
  }
};

/** Nebula sometimes re-renders the player (or the page around it): put the glow back when that happens. */
let ambientInterval = 0;
const keepAmbient = () => {
  if (ambientInterval) return;
  ambientInterval = window.setInterval(() => {
    if (!options.ambientLight || ambient.attached) return;
    const player = findAPlayer();
    if (player) ambient.toggle(player, true);
  }, 1000);
};

export const findAPlayer = () => document.querySelector<Player>('#video-player video');

export const getAPlayer = (maxiter: number | null = 10) => new Promise<Player>((resolve, reject) => {
  let iter = 0;
  const i = window.setInterval(() => {
    if (maxiter !== null && iter++ > maxiter) {
      window.clearInterval(i);
      reject('No player found');
      return;
    }
    const player = findAPlayer();
    if (player) {
      window.clearInterval(i);
      resolve(player);
    }
  }, 100);
});
let buttonInterval: number = 0;
const waitForButtonsAndSetIds = (maxiter: number | null = 1000) => new Promise((resolve, reject) => {
  let iter = 0;
  window.clearInterval(buttonInterval);
  const i = buttonInterval = window.setInterval(() => {
    try {
      setDefaultIds();
      window.clearInterval(i);
      resolve(void 0);
    } catch (err) {
      if (maxiter !== null && iter++ > maxiter) {
        window.clearInterval(i);
        reject(err);
        return;
      } else {
        console.dev.warn('Skipping:', err);
      }
    }
  }, 100);
});

const waitForPlayerControls = (player: Player, maxiter: number | null = 10) => new Promise((resolve, reject) => {
  let iter = 0;
  const i = window.setInterval(() => {
    if (maxiter !== null && iter++ > maxiter) {
      window.clearInterval(i);
      reject('No element found');
      return;
    }
    const sub = player.closest('#video-player').querySelectorAll<HTMLElement>('#toggle-play-button, #volume-toggle-button, #auto-play-switch, #subtitles-toggle-button, #settings-button, #theater-mode-button, #fullscreen-mode-button');
    console.debug('found player controls:', sub);
    if (sub.length === 7) {
      window.clearInterval(i);
      resolve(sub);
    }
  }, 100);
});

let playerControlLock = false;
const addPlayerControls = async (player: Player) => {
  if (playerControlLock) return;
  playerControlLock = true;
  try {
    console.dev.log('Adding controls to player', player);

    const controls = document.querySelectorAll('#video-controls > :not(:first-child, .enhancer-tooltip) > :first-child, #video-controls > :not(:first-child, .enhancer-tooltip) > :nth-child(2)');
    const left = controls[0];
    const right = controls[controls.length - 1];
    const collect = (id: string) => {
      if (id === 'time') return findTime(controls);
      let node = player.closest('#video-player').querySelector(`#${id}`);
      console.dev.debug(id, node);
      while (node !== null) {
        const parent = node.parentElement;
        if (parent === left || parent === right) break;
        node = parent;
      }
      return node;
    };
    const builtins = builtinComponents.map(collect);
    const ours = oursComponents.map(collect);
    for (let i = 0; i < builtinComponents.length; i++) {
      if (builtinComponents[i] === null) throw new Error('Failed to find ' + builtins[i]);
    }
    for (let i = 0; i < oursComponents.length; i++) {
      if (ours[i] !== null) continue;
      if (oursComponents[i] === 'speeddial') {
        ours[i] = await createSpeedDial(player, options);
        left.appendChild(ours[i]);
      } else {
        console.assert(false, 'Unknown component', oursComponents[i]);
      }
    }

    const sorted = componentsSorted(options.playerSettings);
    let idx = 0;
    let lastContainer: Element | undefined = undefined;
    for (const comp of sorted) {
      const container = componentSlot(comp, options.playerSettings[comp], left, right);

      const bidx = builtinComponents.indexOf(comp as any);
      const oidx = oursComponents.indexOf(comp as any);
      const c = bidx >= 0 ? builtins[bidx] : ours[oidx];

      if (lastContainer != container) idx = 0;
      else if (c != null) idx += 1;
      lastContainer = container;

      if (c == null) continue;
      if (idx == 0) container.children[0].before(c);
      else container.children[idx - 1].after(c);
    }

    for (let i = 0; i < builtinComponents.length; i++) {
      builtins[i]?.classList.toggle('enhancer-hidden', !(options.playerSettings[builtinComponents[i]]?.enabled ?? true));
    }
    for (let i = 0; i < oursComponents.length; i++) {
      ours[i]?.classList.toggle('enhancer-hidden', !(options.playerSettings[oursComponents[i]]?.enabled ?? true));
    }

    attachVolumeText(player, controls, options);
    attachEndTime(player, builtins[builtinComponents.indexOf('time')]);
  } finally {
    playerControlLock = false;
  }
};

/** Hovering the time display shows the wall-clock time the video ends at, at the current speed. */
const attachEndTime = (player: Player, time: Element | null) => {
  if (!(time instanceof HTMLElement) || time.dataset.enhancerEndTime) return;
  time.dataset.enhancerEndTime = 'true';
  time.addEventListener('mouseenter', () => {
    const text = endTimeText(player, msgs['playerEndsAt']);
    if (text) time.title = text;
    else time.removeAttribute('title');
  });
};

/*
 * Nebula re-renders the player controls on some layout changes (e.g. toggling theater mode), which drops the
 * buttons we added and the ids we set. Watch for that and add them again.
 */
let controlsObserver: MutationObserver | null = null;
let reattachTimer = 0;
const watchControls = () => {
  if (controlsObserver) return;
  controlsObserver = new MutationObserver(() => {
    if (reattachTimer) return;
    reattachTimer = window.setTimeout(() => {
      reattachTimer = 0;
      reattachControls();
    }, 150);
  });
  controlsObserver.observe(document.body, { childList: true, subtree: true });
};
export const reattachControls = async () => {
  if (!document.querySelector('#video-controls') || document.getElementById('speeddial')) return;
  const player = findAPlayer();
  if (!player) return;
  try {
    console.dev.log('Player controls were re-rendered, adding ours again');
    await waitForButtonsAndSetIds(20);
    await addPlayerControls(player);
  } catch (err) {
    console.debug('Could not re-add player controls:', err);
  }
};

const onPlayerEnded = async (player: Player) => {
  if (player.closest('#video-player').querySelector('.enhancer-queue-control-next')?.classList.contains('disabled')) {
    console.dev.log('Ended: updating controls');
    const replay = player.closest('#video-player').querySelector('button[aria-label="Replay"]');
    if (replay) replay.id = 'toggle-play-button';
    await addPlayerControls(player);
  }
};

const onPlayerSeeked = async (player: Player) => {
  console.dev.log('Seeked: updating controls');
  const replay = player.closest('#video-player').querySelector('button[aria-label="Replay"], button[aria-label="Play"], button[aria-label="Pause"]');
  if (replay) replay.id = 'toggle-play-button';
  await addPlayerControls(player);
};

let capsHide: () => void | undefined = undefined;
const keydownHandler = (e: KeyboardEvent) => {
  let isCaps = e.getModifierState('CapsLock');
  if (e.key === 'CapsLock') isCaps = !isCaps; // modifier state is updated after the event
  if (isCaps) capsHide = notification(msgs['playerCaps'], null);
  else {
    capsHide?.();
    capsHide = undefined;
  }

  if (e.altKey || e.ctrlKey || e.metaKey)
    return;
  if (document.activeElement.tagName === 'INPUT')
    return;
  const pressedKey = e.key;
  const player = findAPlayer();
  if (!player)
    return;
  const wrapper = player.closest<HTMLElement>('#video-player');

  switch (pressedKey) {
    case ',':
      player.currentTime = player.currentTime - 0.03; // "frame" back
      notification(msgs['playerFrameBack'], 1000, wrapper);
      break;
    case '.':
      player.currentTime = player.currentTime + 0.03; // "frame" forward
      notification(msgs['playerFrameForward'], 1000, wrapper);
      break;
    case '0': case '1': case '2': case '3': case '4':
    case '5': case '6': case '7': case '8': case '9':
      lastPositon = player.currentTime;
      player.currentTime = player.duration * (+pressedKey) / 10;
      break;
    case 'Home':
      lastPositon = player.currentTime;
      player.currentTime = 0;
      break;
    case 'End':
      lastPositon = player.currentTime;
      player.currentTime = player.duration;
      break;
    case '<':
      player.playbackRate = Math.max(Math.round((player.playbackRate - options.playbackChange) * 100) / 100, 0.1);
      notification(`${msgs['playerSpeed']}: ${player.playbackRate}`, 1000, wrapper);
      break;
    case '>':
      player.playbackRate = Math.round((player.playbackRate + options.playbackChange) * 100) / 100;
      notification(`${msgs['playerSpeed']}: ${player.playbackRate}`, 1000, wrapper);
      break;
    case ' ': // normally handled by video.js, but they don't use capture, see #12
      if (player.paused) player.play(); else player.pause();
      break;
    case 'z':
    case 'Z': {
      const curPos = player.currentTime;
      if (lastPositon != undefined) player.currentTime = lastPositon;
      lastPositon = curPos;
    } break;
    default:
      return;
  }
  e.stopPropagation();
  e.preventDefault();
};

const wheelHandler = async (e: WheelEvent) => {
  if (!options.volumeEnabled)
    return;
  const player = findAPlayer();
  if (!player)
    return;
  const target = e.target as HTMLElement;
  if (target.closest('div#video-player') === null) // only consider sub-elements of player
    return;
  e.stopPropagation();
  e.preventDefault();

  // use polynomial as approximation for logarithmic scale (https://www.dr-lex.be/info-stuff/volumecontrols.html)
  // using x^2 now because x^4 is too aggressive for this range
  const pow = 2;
  const cur = options.volumeLog ? Math.pow(player.volume, 1 / pow) : player.volume; // root
  const v = cur - Math.sign(e.deltaY) * options.volumeChange;
  const n = options.volumeLog ? Math.pow(Math.max(v, 0), pow) : v; // if log, also take care that it's not negative (x^2 increases again below x=0)
  player.volume = Math.min(e.deltaY * options.volumeChange > 0 && n < 0.01 ? 0 : n, 1); // lower volume and below threshold -> mute

  // (player.controlBar.getChild('VolumeText') as InstanceType<Comp<typeof VolumeText>>).show(); TODO
};

export const setupHistory = () => {
  try {
    const root = document.getElementById('root');
    for (const key of Object.keys(root)) {
      if (key.startsWith('__reactContainer')) {
        let obj = root[key] as any;
        while (true) {
          if (obj.stateNode && obj.stateNode.history) {
            if (obj.stateNode.history.__enhancer_handled) return true;
            /* eslint-disable-next-line camelcase */
            obj.stateNode.history.__enhancer_handled = true;
            const history = obj.stateNode.history as History;
            window.addEventListener('message', ev => {
              try {
                const data = JSON.parse(ev.data);
                if (data.type !== Message.HISTORY) return;
                switch (data.action) {
                  case 'push':
                    history.push(data.to, data.state);
                    break;
                  case 'replace':
                    history.replace(data.to, data.state);
                    break;
                }
              } catch { }
            });
            return true;
          }
          if (!obj.child) break;
          obj = obj.child;
        }
        break;
      }
    }
  } catch (e) {
    console.error(e);
  }
  return false;
};

interface Store<T> {
  getInitialState: () => T,
  getState: () => T & { set: (n: Partial<T>) => void; },
  setState: (n: T | ((old: T) => T), options?: any) => void,
  subscribe: <U>(selector: (state: T) => U, notify: (old_value: U, new_value: U) => void, options?: Partial<{ equalityFn: (o: U, n: U) => boolean, fireImmediately: boolean; }>) => (() => void),
}

interface VideoStoreData {
  airPlayAvailable: boolean;
  airPlayConnected: undefined;
  aspectRatio: number,
  autoplayAvailable: boolean;
  autoplayEnabled: boolean;
  buffered: number[];
  chromecastAvailable: boolean;
  chromecastConnected: boolean;
  chromecastDeviceName: string;
  chromecastQueue: undefined;
  currentAutoLevel: any;
  currentLanguage: string;
  currentTime: number;
  deviceSupportsVideoCodecs: boolean;
  duration: number,
  fullScreenAvailable: boolean;
  hasEnded: boolean;
  isBuffering: boolean;
  isEndScreenShowing: boolean;
  isFullScreen: boolean;
  isInitialized: boolean;
  isMuted: boolean;
  isPictureInPicture: boolean;
  isPlaying: boolean;
  isScrubbing: boolean;
  isSeeking: boolean;
  mediaId: string;
  mediaSessionMetadata: any;
  mediaTitle: 'The Hunt For the World\'s Top-4 Most Wanted Leaders';
  mediaType: 'video/mp4';
  muteChangeAvailable: true;
  muxData: any;
  pictureInPictureAvailable: undefined;
  playbackSpeed: number;
  quality: number;
  qualityLevels: ({ height: number; } & Record<string, any>)[];
  resetTech: () => void;
  src: string;
  subtitles: { label: string, language: string; }[];
  volume: number;
  volumeChangeAvailable: boolean;
  wasEverPlayed: boolean;
}

interface PlayerHandlers {
  store: Store<VideoStoreData>,
  hls: any,
  options: Record<string, any>,
  relativeSeek: any,
  videoElement: HTMLVideoElement,
  changeLanguage: (name: string) => void,
  nextFrame: () => void,
  previousFrame: () => void,
  setCurrentTime: (time: number) => void,
  setHls: (hls: any) => void,
  setQualityLevel: (level: number) => void,
}

const getPlayerController = () => {
  try {
    const root = document.getElementById('video-player');
    if (!root) {
      console.warn('Player not found');
      return undefined;
    }
    for (const key of Object.keys(root)) {
      if (key.startsWith('__reactProps')) {
        for (const child of (root[key] as any).children) {
          if (child && child.props && child.props.playerHandlers)
            return child.props.playerHandlers as PlayerHandlers;
        }
        break;
      }
    }
  } catch (e) {
    console.error(e);
  }
  console.dev.error('Player handlers not found');
  return undefined;
};

const setPlayerQuality = () => {
  const handlers = getPlayerController();
  if (!handlers || !handlers.store) return;
  const state = handlers.store.getState();
  const levels = state.qualityLevels.map(e => e.height);
  if (levels.length === 0) {
    console.dev.debug('No quality levels defined, postponing setting of quality');
    return;
  }
  let targetQuality: number;
  switch (options.qualityType) {
    case QualityType.Highest:
      targetQuality = Math.max(...levels);
      break;
    case QualityType.Lowest:
      targetQuality = Math.min(...levels);
      break;
    case QualityType.PreferredChooseHigher:
      // sort ascending, choose first which is higher than preferred
      targetQuality = levels.filter(a => a >= options.preferredQuality).toSorted((a, b) => a - b)[0];
      break;
    case QualityType.PreferredChooseLower:
      targetQuality = levels.filter(a => a <= options.preferredQuality).toSorted((a, b) => b - a)[0];
      break;
    default:
      return;
  }
  if (state.quality === targetQuality) {
    console.dev.debug('Target quality', targetQuality, 'already matches current state');
    return;
  }
  console.log('Setting quality to', targetQuality, 'setting was', options.qualityType);
  handlers.setQualityLevel(targetQuality);
};