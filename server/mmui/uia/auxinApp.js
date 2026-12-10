const logger = require('../../logger');
const protocol = require('../protocol');
const navigationState = require('../state/navigationState');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const mediaInputs = require('../services/mediaInputs');

const sendContextChange = protocol.sendContextChange;

// Counterpart of libjciuiaauxin.so. The AUX application has one context (AuxInActive, the
// NowPlaying screen with the Source and Settings buttons) and one message, Sbn_DeviceStatus, which
// makes the GUI show the "inserted" / "removed" notification (jci/gui/apps/auxin/js/auxinApp.js).
// What the library sends when the plug is pulled while AUX plays is UIA_AUXIN_SendAuxModeOff and
// UIA_AUXIN_SendIntentParentAndShowRemovedWink: the parent (the Entertainment list) and the
// GUI_AuxRemoved_Alert wink.

const UIA_ID = 'auxin';

// The GUI connections that have the application open (it is loaded in the GUI only then).
const clients = new Set();
let wasPlugged = false;

function send(ws, msgId, payload) {
    ws.send(JSON.stringify({ msgType: 'msg', uiaId: UIA_ID, msgId: msgId, params: { payload } }));
    logger.debug(UIA_ID, 'Sent message msgId=%s', msgId);
}

function isActive() {
    const stack = navigationState.goBackStack;
    const top = stack.length > 0 ? stack[stack.length - 1] : undefined;
    return Boolean(top && top.uiaId === UIA_ID);
}

// The plug changed: tell the GUI (the notification), and when AUX is on screen and the plug was
// pulled, leave it with the "AUX removed" wink.
mediaInputs.onChange((inputs) => {
    if (inputs.auxPlugged === wasPlugged) {
        return;
    }
    wasPlugged = inputs.auxPlugged;
    const leaving = !inputs.auxPlugged && isActive();
    clients.forEach((ws) => {
        send(ws, 'Sbn_DeviceStatus', {
            status: inputs.auxPlugged ? 'CONNECTED_IDLE' : 'DISCONNECTED'
        });
        if (leaving) {
            ws.send(
                JSON.stringify({
                    msgType: 'alert',
                    uiaId: UIA_ID,
                    alertId: 'GUI_AuxRemoved_Alert',
                    params: {}
                })
            );
            sendContextChange(ws, 'system', 'Entertainment');
        }
    });
});

// What the application sends when it becomes the source: nothing but the context (AUX has no
// data of its own).
function sendState(ws) {
    wasPlugged = mediaInputs.getState().auxPlugged;
    clients.add(ws);
    if (typeof ws.once === 'function') {
        ws.once('close', () => clients.delete(ws));
    }
}

function open(ws) {
    sendContextChange(ws, UIA_ID, 'AuxInActive');
}

function register() {
    statusMenu.implemented.auxin = true;
    audioSourceManager.register('auxin', { sendState, open });
}

const events = {
    // The source button: the Entertainment list (SendIntentParent). AUX keeps playing.
    SelectSource: (ws) => sendContextChange(ws, 'system', 'Entertainment'),
    // The Settings button: the Sound tab of Settings, on top of the AUX screen.
    SelectSettings: (ws) => sendContextChange(ws, 'audiosettings', 'SoundTab')
};

module.exports = {
    uiaId: UIA_ID,
    events: events,
    register: register,
    sendState: sendState,
    open: open
};
