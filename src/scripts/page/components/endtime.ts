type Playback = Pick<HTMLVideoElement, 'duration' | 'currentTime' | 'playbackRate'>;

/** Wall-clock seconds until the video ends at the current playback rate, or null if unknown. */
export const remainingSeconds = ({ duration, currentTime, playbackRate }: Playback): number | null => {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime) || !(playbackRate > 0)) return null;
  return Math.max(duration - currentTime, 0) / playbackRate;
};

/** The time of day at which the video will end, taking the playback rate into account. */
export const endTime = (player: Playback, now = Date.now()): Date | null => {
  const remaining = remainingSeconds(player);
  return remaining === null ? null : new Date(now + remaining * 1000);
};

export const formatClock = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** e.g. "Ends at 21:34", or null if the duration is not known yet. */
export const endTimeText = (player: Playback, label: string, now = Date.now()): string | null => {
  const end = endTime(player, now);
  return end === null ? null : `${label} ${formatClock(end)}`;
};
