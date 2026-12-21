import type { Player } from '../player';

/** The frame is sampled tiny: the blur does the rest, and it keeps the cost negligible. */
const SAMPLE_WIDTH = 48;
const SAMPLE_HEIGHT = 27;
const FRAME_MS = 100;
const CLASS = 'enhancer-ambient';
/** How far the glow reaches beyond each edge of the player, as a share of its size. */
const SPREAD = 0.16;
/** Extra room above the player in the normal layout, so the glow shows above it too (the site header is opaque). */
const TOP_ROOM = '48px';
const OPACITY = '0.55';

type Box = { left: number, top: number, width: number, height: number; };

/** Where the glow goes, relative to the element it is placed in: exactly behind the player. */
export const overlayBox = (parent: DOMRect | Box, player: DOMRect | Box, scrollLeft = 0, scrollTop = 0, spread = 0): Box => ({
  left: player.left - parent.left + scrollLeft - player.width * spread,
  top: player.top - parent.top + scrollTop - player.height * spread,
  width: player.width * (1 + 2 * spread),
  height: player.height * (1 + 2 * spread),
});

/**
 * A tile of faint random noise laid over the glow. A wide blur over a dark page leaves visible bands of colour (8 bits
 * per channel are too few for such a smooth gradient); a little noise breaks them up.
 */
let noiseUrl: string | null = null;
const noise = () => {
  if (noiseUrl) return noiseUrl;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return noiseUrl = c.toDataURL();
};

/** Theater mode fills the tab: there is no room around the player for a glow. */
export const isTheater = (player: Box, viewportWidth: number) => player.width >= viewportWidth - 2;

/**
 * Ambient light: a blurred, enlarged copy of the video behind the player, so the colours near its edges spill into the
 * page around it. Only in the normal layout (theater mode and fullscreen leave no room around the player).
 */
export class AmbientLight {
  private glow: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private player: Player | null = null;
  private container: HTMLElement | null = null;
  private marginTop = '';
  private timer = 0;
  private observer: ResizeObserver | null = null;
  private readonly draw = () => this.drawFrame();
  private readonly start = () => this.startLoop();
  private readonly stop = () => {
    this.stopLoop();
    this.drawFrame();
  };
  private readonly layout = () => this.place();

  get attached() {
    return this.glow?.isConnected === true && this.container?.isConnected === true;
  }

  /** Turns the glow on for `player`, or off, as the option says. */
  toggle(player: Player | null, enabled: boolean) {
    if (!enabled || !player) return this.detach();
    if (this.player === player && this.attached) return;
    this.attach(player);
  }

  private attach(player: Player) {
    this.detach();
    const container = player.closest<HTMLElement>('#video-player');
    const parent = container?.parentElement;
    if (!container || !parent) return;

    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    // Fade out towards the outer edge on all four sides (two fades intersected, so the glow follows the player's
    // rectangle instead of an oval), along an ease-in curve rather than a straight line so it sinks gently into the dark.
    const zone = SPREAD / (1 + 2 * SPREAD) * 100;
    const curve: [number, number][] = [ [ 0, 0 ], [ 0.3, 0.06 ], [ 0.5, 0.2 ], [ 0.7, 0.45 ], [ 0.85, 0.72 ], [ 1, 1 ] ];
    const stops = (from: 'start' | 'end') => curve
      .map(([ at, alpha ]) => `rgb(0 0 0 / ${alpha}) ${(from === 'start' ? at * zone : 100 - at * zone).toFixed(2)}%`);
    const along = (dir: string) => `linear-gradient(to ${dir}, ${[ ...stops('start'), ...stops('end').reverse() ].join(', ')})`;
    const fade = `${along('right')}, ${along('bottom')}`;
    const masked = { maskImage: fade, webkitMaskImage: fade, maskComposite: 'intersect', webkitMaskComposite: 'source-in' };
    Object.assign(canvas.style, {
      position: 'absolute', pointerEvents: 'none', width: '100%', height: '100%', left: '0', top: '0', ...masked,
    });
    // The blur goes on a wrapper, after the fade: it also rounds the corners and softens what is left of the edges.
    const light = document.createElement('div');
    Object.assign(light.style, { position: 'absolute', inset: '0', pointerEvents: 'none', filter: 'blur(48px) saturate(1.25)' });
    light.append(canvas);
    const glow = document.createElement('div');
    glow.className = CLASS;
    glow.setAttribute('aria-hidden', 'true');
    Object.assign(glow.style, {
      position: 'absolute', pointerEvents: 'none', zIndex: '0', transition: 'opacity 0.3s', opacity: OPACITY,
    });
    const grain = document.createElement('div');
    Object.assign(grain.style, {
      position: 'absolute', inset: '0', pointerEvents: 'none', backgroundImage: `url(${noise()})`,
      opacity: '0.035', mixBlendMode: 'overlay', ...masked,
    });
    glow.append(light, grain);
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.style.zIndex = '1';
    this.marginTop = container.style.marginTop;
    parent.insertBefore(glow, container);

    this.glow = glow;
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.player = player;
    this.container = container;
    this.observer = new ResizeObserver(this.layout);
    this.observer.observe(container);
    window.addEventListener('resize', this.layout);
    document.addEventListener('fullscreenchange', this.layout);
    player.addEventListener('play', this.start);
    player.addEventListener('pause', this.stop);
    player.addEventListener('ended', this.stop);
    player.addEventListener('seeked', this.draw);
    player.addEventListener('loadeddata', this.draw);
    this.place();
    if (!player.paused) this.startLoop();
    else this.drawFrame();
  }

  detach() {
    this.stopLoop();
    this.observer?.disconnect();
    window.removeEventListener('resize', this.layout);
    document.removeEventListener('fullscreenchange', this.layout);
    if (this.player) {
      this.player.removeEventListener('play', this.start);
      this.player.removeEventListener('pause', this.stop);
      this.player.removeEventListener('ended', this.stop);
      this.player.removeEventListener('seeked', this.draw);
      this.player.removeEventListener('loadeddata', this.draw);
    }
    if (this.container) this.container.style.marginTop = this.marginTop;
    this.glow?.remove();
    this.glow = this.canvas = this.context = this.player = this.container = this.observer = null;
  }

  private place() {
    if (!this.glow || !this.container) return;
    const parent = this.glow.parentElement;
    if (!parent) return;
    const hidden = this.hidden();
    this.container.style.marginTop = hidden ? this.marginTop : TOP_ROOM;
    const box = overlayBox(parent.getBoundingClientRect(), this.container.getBoundingClientRect(), parent.scrollLeft, parent.scrollTop, SPREAD);
    Object.assign(this.glow.style, {
      left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    });
    this.glow.style.opacity = hidden ? '0' : OPACITY;
  }

  private hidden() {
    return !this.container || !!document.fullscreenElement || isTheater(this.container.getBoundingClientRect(), window.innerWidth);
  }

  private startLoop() {
    if (this.timer) return;
    this.timer = window.setInterval(this.draw, FRAME_MS);
  }

  private stopLoop() {
    window.clearInterval(this.timer);
    this.timer = 0;
  }

  private drawFrame() {
    if (!this.attached) return this.detach(); // the page moved on and took the player with it
    if (!this.context || !this.player || this.player.readyState < 2 || this.hidden()) return;
    try {
      // Drawing a cross-origin video is allowed; only reading the pixels back would not be, and we never do.
      this.context.drawImage(this.player, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    } catch (err) {
      console.debug('Ambient light: could not draw the frame', err);
    }
  }
}
