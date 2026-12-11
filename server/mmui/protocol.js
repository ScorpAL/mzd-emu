const navigationState = require('./state/navigationState');
const logger = require('../logger');

function withSeqByte(jsonStr, seq) {
    return jsonStr + String.fromCharCode(seq % 128);
}

const transitionFalse = JSON.stringify({ msgType: 'transition', enabled: false });
const transitionTrue = JSON.stringify({ msgType: 'transition', enabled: true });

let globalcontextSeq = 0;
const currAppId = 1;
// True while captureContext runs: the screen change is made without a GUI, so it is not logged.
let capturing = false;
// The screen each GUI connection shows now: { uiaId, ctxtId }. The firmware knows which application has the
// focus (UIAM_GetFocusedApp); the applications that must tell a screen from a background state (the phone
// applications: an error is a dialog on their own screen, and a status bar notification elsewhere) ask here.
const screens = new WeakMap();

const sendContextChange = function (ws, uiaId, ctxtId, params, contextSeq, skipGoBackPush) {
    if (typeof contextSeq == 'undefined') {
        contextSeq = globalcontextSeq;
        globalcontextSeq += 1;
    }
    const ctxtChgMsg = JSON.stringify({
        msgType: 'ctxtChg',
        ctxtId: ctxtId,
        uiaId: uiaId,
        params: params,
        contextSeq: contextSeq
    });
    const focusStackMsg = JSON.stringify({
        msgType: 'focusStack',
        appIdList: [{ id: uiaId }, { id: currAppId }]
    });
    const seqByte = contextSeq;
    // A screen change is four frames on the wire; the log shows it as one line.
    ws.send(withSeqByte(transitionTrue, seqByte));
    ws.send(withSeqByte(ctxtChgMsg, seqByte));
    ws.send(withSeqByte(focusStackMsg, seqByte));
    ws.send(withSeqByte(transitionFalse, seqByte));
    if (!capturing) {
        logger.info('screen', '%s/%s', uiaId, ctxtId);
        screens.set(ws, { uiaId, ctxtId });
    }

    if (
        !skipGoBackPush &&
        (uiaId === 'system' ||
            uiaId === 'vdt' ||
            uiaId === 'ecoenergy' ||
            uiaId === 'warnguide' ||
            uiaId === 'schedmaint' ||
            uiaId === 'syssettings' ||
            uiaId === 'vehsettings' ||
            uiaId === 'audiosettings' ||
            uiaId === 'sysupdate' ||
            uiaId === 'btpairing' ||
            uiaId === 'netmgmt' ||
            uiaId === 'fmradio' ||
            uiaId === 'amradio' ||
            uiaId === 'cd' ||
            uiaId === 'usbaudio' ||
            uiaId === 'auxin')
    ) {
        navigationState.goBackStack.push({
            uiaId: uiaId,
            ctxtId: ctxtId,
            params: params,
            contextSeq: contextSeq
        });
    }
};

// The back stack entry that `show(ws)` (a function that opens a screen) would make, without showing
// anything: the entry is taken off the stack again and returned (undefined when none was made). The
// audio source manager uses it to put the screen of a source that took over in the background in
// the place of the screens of the source that was lost (EC 80).
const captureContext = function (show) {
    const stack = navigationState.goBackStack;
    const before = stack.length;
    const wasCapturing = capturing;
    capturing = true;
    try {
        show({ send: () => {} });
    } finally {
        capturing = wasCapturing;
    }
    return stack.splice(before)[0];
};

// The screen that a GUI connection shows now, or undefined before the first context change.
const currentScreen = function (ws) {
    return screens.get(ws);
};

// Back one screen (the native stackAction Pop, what Global.GoBack does): the screen below the top of
// the back stack is shown again without being pushed a second time. Nothing happens on the last one.
const popContext = function (ws) {
    const stack = navigationState.goBackStack;
    if (stack.length > 1) {
        stack.pop();
        const context = stack[stack.length - 1];
        sendContextChange(
            ws,
            context.uiaId,
            context.ctxtId,
            context.params,
            context.contextSeq,
            true
        );
    }
};

// The firmware parks an application in its Idle context (boot preload, Deactivate). The GUI ignores a
// ctxtChg with ctxtId "Idle" before it does anything else (GuiFramework.js, _contextChange), but the
// focusStack frame of a full context change would still load the application and move the focus
// to it. So Idle is the context change frame alone, with no transition and no focus stack
// (emulator choice, EC 12); it is no back stack entry.
const sendIdle = function (ws, uiaId) {
    const contextSeq = globalcontextSeq;
    globalcontextSeq += 1;
    const ctxtChgMsg = JSON.stringify({
        msgType: 'ctxtChg',
        ctxtId: 'Idle',
        uiaId: uiaId,
        contextSeq: contextSeq
    });
    ws.send(withSeqByte(ctxtChgMsg, contextSeq));
    logger.info('screen', '%s/Idle', uiaId);
};

module.exports = {
    withSeqByte: withSeqByte,
    sendContextChange: sendContextChange,
    sendIdle: sendIdle,
    captureContext: captureContext,
    currentScreen: currentScreen,
    popContext: popContext,
    transitionTrue: transitionTrue,
    transitionFalse: transitionFalse
};
