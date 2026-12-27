import { creatorLink, isPlusContent, isWatchProgress, uploadDurationLocation, uploadTimeLocation, watchProgressLocation } from '../../helpers/locations';
import { BrowserMessage, HideInSlider, calcOuterBounds, debounce, explicitHistoryPageRegex, getBase, getBrowserInstance, getFromStorage, injectScript, isVideoListPage, isVideoPage, parseDuration, setToStorage, toTimeString, uploadIsBefore, uploadIsLongerThan, videoselector, ytvideo } from '../../helpers/sharedExt';
import { loadPrefix, xhrPrefix } from '../../page/dispatcher';
import { CreatorSettings, addCreatorSettings, init as initCreator } from './creator-settings';
import { handle } from './message';

const msg = getBrowserInstance().i18n.getMessage;

const optionsDefaults = {
  youtube: false,
  gridAsList: false,
  theme: '',
  customScriptPage: '',
  hideVideosEnabled: false,
  hideVideosPerc: 80,
  showAtMostVideos: 0,
  creatorSettings: {} as Record<string, CreatorSettings>,
  visitedColor: '',
  hideInSlider: HideInSlider.GrayOverlay as keyof typeof HideInSlider,
};
let options = { ...optionsDefaults };

export const nebula = async () => {
  const {
    youtube,
    gridAsList,
    theme,
    customScriptPage,
    hideVideosEnabled,
    hideVideosPerc,
    visitedColor,
  } = options = await getFromStorage(optionsDefaults);

  console.debug('Youtube:', youtube, 'Grid as List:', gridAsList, 'Theme:', theme, 'visitedColor:', visitedColor,
    '\nhide videos?', hideVideosEnabled, 'with perc watched:', hideVideosPerc);

  if (!theme) try {
    const newtheme = JSON.parse(localStorage.getItem('colorSchemeSetting'));
    console.debug('Detected theme', newtheme);
    setToStorage({ theme: newtheme });
  } catch { }
  initCreator();

  // attach listeners
  window.addEventListener('message', handle);
  document.addEventListener(`${loadPrefix}-video`, maybeLoadComments);
  document.addEventListener(`${loadPrefix}-creator`, addCreatorSettings);
  document.addEventListener(loadPrefix, doVideoActions);
  document.addEventListener(xhrPrefix, doVideoActions);
  document.body.addEventListener('mouseover', hover);
  document.body.addEventListener('click', click, { capture: true });
  doVideoActions();

  // inject web content script
  await injectScript(getBrowserInstance().runtime.getURL('/scripts/player.js'), document.body);

  // start up own content
  await maybeLoadComments();

  // inject custom script (if available)
  if (customScriptPage)
    await injectScript(document.body, customScriptPage);
  setStyles();

  document.body.classList.add('enhancer-initialized');

  getBrowserInstance().storage.onChanged.addListener(changed => {
    Object.keys(options).forEach(prop => {
      if (prop in changed && 'newValue' in changed[prop]) {
        /* @ts-expect-error for some reason, options[prop] narrows to never... */
        options[prop] = changed[prop].newValue as typeof options[typeof prop];
      }
    });
    doVideoActions();
    setStyles();
    maybeLoadComments();
  });
};

const setStyles = () => {
  const { visitedColor, gridAsList, hideInSlider } = options;
  document.body.classList.toggle('enhancer-videoGridAsList', gridAsList);
  document.getElementById('enhancer-styles')?.remove();

  // set hidden creator overlay content from translation
  const s = document.createElement('style');
  s.id = 'enhancer-styles';
  switch (hideInSlider) {
    case HideInSlider.HideDangerously:
      s.textContent = '.enhancer-hiddenVideo { display: none; }';
      break;
    case HideInSlider.Invisible:
      s.textContent = '.enhancer-hiddenVideo { opacity: 0; } .enhancer-hiddenVideo, .enhancer-hiddenVideo * { pointer-events: none; }';
      break;
    case HideInSlider.GrayOverlay:
    default:
      s.textContent = `.enhancer-hiddenVideo::after { content: ${JSON.stringify(msg('pageCreatorHidden'))}; }`;
      break;
  }
  const c = visitedColor.split(';')[0];
  if (c) s.textContent += `\n:root { --visited-color: ${c}; }\na[href^='/videos/']:visited > div > * /* video link */ { color: var(--visited-color); }`;
  document.head.appendChild(s);
};

const doVideoActions = debounce(() => {
  console.dev.debug('Video actions');
  // hide creators
  if (isVideoListPage()) {
    const cb = () => {
      const videoElements = Array.from(document.querySelectorAll<HTMLElement>(videoselector));
      const toRemove = videoElements.map(el => {
        const creator = creatorLink(el)?.split('/')?.[1];
        const hide = checkHideVideo(el, creator, options.creatorSettings, options.hideVideosEnabled, options.hideVideosPerc);
        return { creator, hide, isHidden: el.parentElement.style.display === 'none' || el.parentElement.classList.contains('enhancer-hiddenVideo') };
      });
      videoElements.forEach((el, index) => {
        // eslint-disable-next-line prefer-const
        let { creator, hide, isHidden } = toRemove[index];
        const byThisCreatorBefore = toRemove.slice(0, index).filter(c => !c.hide && c.creator === creator).length;
        if (options.showAtMostVideos > 0 && creator && byThisCreatorBefore >= options.showAtMostVideos) {
          console.debug('Hiding video because visible limit reached', `(was ${byThisCreatorBefore})`, creator);
          hide = true;
        }
        if (!hide || isHidden) return;
        // in slider, show "hidden by you" to avoid empty/broken sliders
        if (el.parentElement.parentElement?.dataset?.layoutWithArrows !== 'true') el.parentElement.style.display = 'none';
        else el.parentElement.classList.add('enhancer-hiddenVideo');
      });
      const anyRemoved = !!toRemove.find(x => x.hide && !x.isHidden);

      console.dev.debug('Iteration: Hid videos?', anyRemoved);
      if (anyRemoved) {
        setTimeout(cb, 100);
      }
    };
    cb();
  }
}, 500);

const hover = (e: MouseEvent) => {
  const target = e.target as HTMLElement;
  if (target.tagName === 'TIME' && target.hasAttribute('datetime')) return timeHover(target as HTMLTimeElement);
};

const timeHover = (e: HTMLTimeElement) => {
  const time = new Date(e.dateTime).toLocaleString().replace(/(\d{1,2}:\d{2}):\d{2}/, '$1'); // remove seconds
  if (!time || isNaN(new Date(e.dateTime).getTime())) return;
  const { rect, offset } = calcOuterBounds(e);
  const el = e.querySelector<HTMLSpanElement>('.enhancer-datetime') || e.appendChild(document.createElement('span'));
  el.textContent = time;
  el.style.left = `${rect.width / 2 - offset}px`;
  el.classList.add('enhancer-datetime');
};

const click = async (e: MouseEvent) => {
  const target = e.target as HTMLElement;

  if (target.closest('#root [role="listbox"]') && location.pathname.startsWith('/settings/preferences'))
    return setTimeout(changeTheme, 0);
};

const maybeLoadComments = () => {
  if (options.youtube && isVideoPage())
    return loadComments();
};
const loadComments = async () => {
  const h2 = Array.from(document.querySelectorAll('h1, h2'));
  if (h2.length < 2) return;
  const title = h2[0].textContent;
  const creator = h2[1].textContent;
  if (!title || !creator) return;
  const nebula = (h2[1].parentElement as HTMLAnchorElement).getAttribute('href').split('/')[1];
  const buttons = Array.from(h2[0].closest('section')?.querySelectorAll('button') ?? []);
  console.dev.log('Found buttons', buttons);
  if (buttons.length < 3) return;
  const e = buttons[1].parentElement;
  if (!e || e.querySelector('.enhancer-yt, .enhancer-yt-err'))
    return; // already requested
  console.debug(`Requesting '${title}' by ${creator} (${nebula})`);

  try {
    const { res: vid, err }: { res?: ytvideo, err?: any; } = await getBrowserInstance().runtime.sendMessage({ type: BrowserMessage.GET_YTID, creator, title, nebula });
    console.dev.log('got:', vid, err);
    if (!vid) throw new Error(err);
    e.querySelectorAll('.enhancer-yt, .enhancer-yt-err, .enhancer-yt-outside, .enhancer-yt-inside').forEach(e => e.remove());
    console.debug('Found video:', vid);
    const v = document.createElement('span');
    v.classList.add('enhancer-yt');
    const a = document.createElement('a');
    a.href = `https://youtu.be/${vid.video}`;
    a.target = '_blank';
    a.textContent = a.href;
    v.append(a, ` (${(vid.confidence * 100).toFixed(1)}%)`);
    v.classList.add('enhancer-yt-inside', ...Array.from(buttons[1].querySelector('span')?.classList ?? []));
    buttons[1].after(v);
  } catch (err) {
    console.debug('Request failed:', err);
    console.dev.error('Failed loading comments:', err);
    const er = document.createElement('span');
    er.classList.add('enhancer-yt-err');
    er.textContent = `${err}`;
    buttons[1].after(er);
  }
  console.debug('Loading comments done.');
};

const changeTheme = () => {
  const theme = JSON.parse(localStorage.getItem('colorSchemeSetting'));
  console.debug('Saving theme', theme);
  setToStorage({ theme });
};

const determineShowWatchedFromSection = (el: HTMLElement): boolean => {
  const section = el.closest('section:has([data-relative-view-all-url])');
  if (!section) return false;
  const target = section.querySelector<HTMLElement>('[data-relative-view-all-url]')!.dataset.relativeViewAllUrl;
  return explicitHistoryPageRegex.test(target);
};

const checkHideVideo = (el: HTMLElement, creator: string, creatorSettings: Record<string, CreatorSettings>, hideWatched: boolean, hidePerc: number): boolean => {
  try {
    const uploadTime = Date.parse(uploadTimeLocation(el).dateTime);
    const duration = parseDuration(uploadDurationLocation(el).textContent);
    let hide = false;
    const showWatched = explicitHistoryPageRegex.test(window.location.pathname) || determineShowWatchedFromSection(el);
    if (creator === '_dummy_channel_') hide = true;
    if (creator && creator in creatorSettings && creatorSettings[creator].hideCompletely) {
      console.debug('Hiding video by creator', creator, `https://${getBase()}/${creator}`);
      hide = true;
    }
    if (!showWatched) {
      if (creator && creator in creatorSettings && creatorSettings[creator].hidePlus && isPlusContent(el)) {
        console.debug('Hiding video with plus content');
        hide = true;
      }
      if (creator && creator in creatorSettings && creatorSettings[creator].hideAfter && uploadIsBefore(uploadTime, creatorSettings[creator].hideAfter)) {
        console.debug('Hiding video as too old, uploaded at', new Date(uploadTime));
        hide = true;
      }
      if (creator && creator in creatorSettings && creatorSettings[creator].hideIfLonger && uploadIsLongerThan(duration, creatorSettings[creator].hideIfLonger)) {
        console.debug('Hiding video as too long, duration', toTimeString(duration));
        hide = true;
      }
      const watchProgress = watchProgressLocation(el);
      if (hideWatched && watchProgress && isWatchProgress(watchProgress)) {
        const ww = getComputedStyle(watchProgress.children[0]).width;
        const pw = getComputedStyle(watchProgress).width;
        const percent = (+ww.slice(0, -2)) / (+pw.slice(0, -2)) * 100;
        if (percent > hidePerc) {
          console.debug('Hiding video above watch percent', hidePerc, `(was ${percent})`);
          hide = true;
        }
      }
    }
    return hide;
  } catch (err) {
    console.dev.error(el, creator);
    console.error(err);
    return false;
  }
};
