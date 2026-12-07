import { Event, Message, getBrowserInstance, getFromStorage, parseTypeObject, replyMessage } from '../../helpers/sharedExt';

type Msg = { type: string, name?: string, [key: string]: any; };

/**
 * handle postMessage event
 * @returns `true` if event handeled, else parsed message
 */
export const handle = (e: MessageEvent) => {
  if (!e.origin.match(/^https?:\/\/(?:.+\.)?nebula\.(?:app|tv)$/))
    return true;
  const msg = parseTypeObject<Msg>(e.data, true);
  if (msg === null)
    return true; // ignore invalid messages
  if (msg.type.startsWith('enhancer-message-') || msg.type.startsWith('enhancer-event-'))
    return true; // ignore replies and events
  console.dev.debug('Handling message', msg);

  let promise: Promise<any>;
  switch (msg.type) {
    case Message.GET_STORAGE:
      promise = getFromStorage(msg.get);
      break;
    case Message.GET_MESSAGE:
      promise = Promise.resolve(getBrowserInstance().i18n.getMessage(msg.message));
      break;
    case Message.REGISTER_LISTENER:
      registerListener(e, msg);
      return true;
    default:
      return msg;
  }
  // use raw promises here because we don't care about the return value, let the rest of the handler continue
  promise.then(val => replyMessage(e, msg.name, val, null)).catch(err => replyMessage(e, msg.name, null, err));
  return true;
};

const registerListener = (e: MessageEvent, msg: Msg) => {
  switch (msg.event) {
    case Event.STORAGE_CHANGE:
      getBrowserInstance().storage.onChanged.addListener((...args) => replyMessage(e, msg.name, args));
      break;
  }
};