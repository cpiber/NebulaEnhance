// Internal
export const enum Message {
  GET_STORAGE = 'getStorage',
  GET_MESSAGE = 'getMessage',

  REGISTER_LISTENER = 'registerListener',

  // why are these not camel-case like the others...
  HISTORY = 'enhancer-history',
  HISTORY_SETUP = 'enhancer-history-setup',

  GET_BROWSE_ID = 'YTgetBrowseId',
  GET_BROWSE_ID_MOBILE = 'YTgetBrowseIdMobile',
  GET_VID_ID_MOBILE = 'YTgetVidIdMobile',
  PAUSE_YT_VIDEO = 'YTpauseVideo',
  MUTE_YT_VIDEO = 'YTmuteVideo',
}

export const enum Event {
  STORAGE_CHANGE = 'storageChange',
}

export const DRAG_INDEX = 'text/index';
export const DRAG_HEIGHT = 'text/height';


export const enum BrowserMessage {
  INIT_PAGE = 'initPageScript',
  LOAD_CREATORS = 'loadCreators',
  GET_YTID = 'getYoutubeId',
  GET_VID = 'getNebulaVid',
}

export const QualityType = {
  Off: 'Off',
  Highest: 'Highest',
  Lowest: 'Lowest',
  PreferredChooseHigher: 'PreferredChooseHigher',
  PreferredChooseLower: 'PreferredChooseLower',
} as const;

export const HideInSlider = {
  GrayOverlay: 'GrayOverlay',
  Invisible: 'Invisible',
  HideDangerously: 'HideDangerously',
} as const;