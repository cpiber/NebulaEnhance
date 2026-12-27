import iconSpeed from '../../../icons/speed.svg';
import { Message, sendMessage } from '../../helpers/shared';
import type { Player } from '../player';
import { endTimeText } from './endtime';
import { newButton } from './htmlhelper';
import { Tooltip } from './tooltip';

const createSpeedDial = async (player: Player, options: { playbackChange: number; }) => {
  const speedMsg = `${await sendMessage(Message.GET_MESSAGE, { message: 'playerNewSpeed' })}:`;
  const speed = await sendMessage(Message.GET_MESSAGE, { message: 'playerSpeed' });
  const endsAt = await sendMessage(Message.GET_MESSAGE, { message: 'playerEndsAt' });

  const button = newButton(speed, 'speeddial', iconSpeed);
  const tooltip = new Tooltip(button, 'speed').appendToPlayer(player);

  const updateTooltip = () => {
    const end = endTimeText(player, endsAt);
    tooltip.setText(`${speed}: ${player.playbackRate}${end ? ` · ${end}` : ''}`);
  };
  const updatePlaybackrate = (rate: number) => {
    player.playbackRate = rate;
    window.localStorage.setItem('player-v2-speed', `${rate}`);
    setTimeout(updateTooltip, 0);
  };

  const toggleTooltip = (force?: boolean) => {
    tooltip.toggle(force);
    updateTooltip();
  };
  const scroll = (e: WheelEvent) => {
    e.stopPropagation();
    e.preventDefault();
    updatePlaybackrate(Math.max(Math.round((player.playbackRate - Math.sign(e.deltaY) * options.playbackChange) * 100) / 100, 0.1));
  };
  const click = () => {
    const ret = window.prompt(speedMsg, `${player.playbackRate}`);
    const r = +ret;
    if (ret !== null && !isNaN(r))
      updatePlaybackrate(r);
  };
  button.addEventListener('mouseenter', toggleTooltip.bind(undefined, true));
  button.addEventListener('mouseleave', toggleTooltip.bind(undefined, false));
  button.addEventListener('wheel', scroll, { passive: false });
  button.addEventListener('click', click);
  window.addEventListener('resize', updateTooltip);
  player.addEventListener('ratechange', updateTooltip);
  return button;
};
export default createSpeedDial;