const logger = require('../../logger');
const protocol = require('../protocol');
const sendContextChange = protocol.sendContextChange;
const navigationState = require('../state/navigationState');
const connectedApps = require('../services/connectedApps');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');

// What the two partly emulated phone applications, Aha (aharadioApp.js) and Stitcher (stitcherApp.js), have in
// common. In the firmware the libraries are one design (libjciuiaaharadio.so and libjciuiastitcher.so: the same
// event names, the same rows, the same helper functions; analysis 29), and the head unit alone cannot play
// anything from them: the audio and the lists come from an application on the phone, over the BLM services
// (blm_ira_aha, blm_ira_stitcher, offboard_service), which the emulator does not have. So the emulator
// reproduces the part that the head unit does by itself:
//   1. The item is clicked in the Entertainment list: the system activates the application (services/
//      connectedApps.js, selectOutcome): the No Device window, the alert, or the application. The application
//      becomes the active audio source at once (the library's SayWeCanPlay / TellCommonWeCanPLAY, called by
//      Activate), and its first screen, the connecting screen (Aha SplashScreen, Stitcher Loading), opens.
//   2. The phone application does not answer (EC 85): after a moment the library gets an error. With the
//      focus it opens the ErrorCondition dialog; without it, it sends a status bar notification and goes to
//      Idle. Either way it tells the audio source manager that it cannot play (StatusUpdateAudio with status 0 and
//      the User reason, takeFocus 0): the source before it takes over in the background.
//   3. OK on the dialog goes back to the Entertainment list (SendIntentParent), as does the "Audio Sources"
//      button of the connecting screen (the attempt goes on in the background).
//   4. The audio profile of the phone goes away: StatusUpdateAudioConnection reaches the application. With the
//      focus it opens ErrorCondition (without a payload), otherwise it goes to Idle.
//   5. Another source is activated: Deactivate, the attempt ends.

// One pending "the phone application did not answer" timer per GUI connection.
function create(options) {
    // `flag` is the name of the dialog flag; one flag belongs to one application (commonApp.js).
    const { uiaId, startContext, config, errorPayload, notification, flag } = options;
    const dialogs = { [flag]: false };
    const timers = new WeakMap();
    // The GUI connections whose application context is not Idle (a connecting screen, a dialog).
    const started = new WeakSet();

    function hasFocus(ws) {
        const screen = protocol.currentScreen(ws);
        return screen !== undefined && screen.uiaId === uiaId;
    }

    function cancelConnect(ws) {
        const timer = timers.get(ws);
        if (timer) {
            clearTimeout(timer);
            timers.delete(ws);
        }
    }

    // The reply of the phone application came (here: its error, the emulator's service cannot answer).
    function answer(ws) {
        timers.delete(ws);
        const focus = hasFocus(ws);
        logger.info(
            uiaId,
            'the phone application did not connect (%s)',
            focus ? 'dialog' : 'notification'
        );
        // The library tells the manager first (SayWeCannotPlay), then the error event reaches the table.
        audioSourceManager.cannotPlay(uiaId);
        if (focus) {
            dialogs[flag] = true;
            sendContextChange(ws, uiaId, 'ErrorCondition', { payload: errorPayload() });
            return;
        }
        started.delete(ws);
        ws.send(JSON.stringify({ msgType: 'msg', uiaId, ...notification() }));
        protocol.sendIdle(ws, uiaId);
    }

    // The audio source manager opens the application: the connecting screen, and the attempt behind it.
    function open(ws) {
        cancelConnect(ws);
        dialogs[flag] = false;
        started.add(ws);
        sendContextChange(ws, uiaId, startContext);
        if (config.connectTimeoutMs <= 0) {
            answer(ws);
            return;
        }
        // Never keep the process alive just for a simulated connection attempt.
        const timer = setTimeout(() => answer(ws), config.connectTimeoutMs).unref();
        timers.set(ws, timer);
        if (typeof ws.once === 'function') {
            ws.once('close', () => cancelConnect(ws));
        }
    }

    // Another source took over (Deactivate): the attempt is given up. The screen is the manager's business.
    function deactivate(ws) {
        cancelConnect(ws);
        started.delete(ws);
    }

    // The Entertainment list item: the system's row (services/connectedApps.js, selectOutcome).
    function handleSelect(ws) {
        cancelConnect(ws);
        dialogs[flag] = false;
        switch (connectedApps.selectOutcome(uiaId)) {
            case 'noDevice':
                // The system window with No / Connect; it is part of the system application (jci/gui/apps/system).
                logger.info(uiaId, 'no phone connected, showing the No Device window');
                sendContextChange(ws, 'system', 'NoDevice');
                break;
            case 'activate':
                // The screens of the application are no back stack entries: the Entertainment list stays below
                // them (EC 84).
                audioSourceManager.activate(ws, uiaId, { keepStack: true });
                break;
            default:
                // A phone but no such application for this vehicle (Canada with J03G): the system's alert.
                logger.info(uiaId, 'not available for this vehicle, showing the alert');
                connectedApps.sendAlert(ws, connectedApps.alertFor(uiaId));
                break;
        }
    }

    // Back to the Entertainment list. The list is already on the back stack (it was open when the item was
    // touched), so it is shown again WITHOUT being pushed a second time. A second entry would make the Back
    // button of the list "do nothing" once for every visit.
    function returnToEntertainment(ws) {
        const stack = navigationState.goBackStack;
        const top = stack[stack.length - 1];
        if (top && top.uiaId === 'system' && top.ctxtId === 'Entertainment') {
            sendContextChange(ws, top.uiaId, top.ctxtId, top.params, top.contextSeq, true);
            return;
        }
        sendContextChange(ws, 'system', 'Entertainment');
    }

    // The "Audio Sources" button of the connecting screen (SelectSource: SendIntentParent). The application's
    // context stays; the attempt goes on in the background.
    function handleSelectSource(ws) {
        dialogs[flag] = false;
        returnToEntertainment(ws);
    }

    // OK on the error dialog (the GUI sends Global.Yes): the row is "SendIntentParent => Idle CLEAR".
    function dismissError(ws) {
        dialogs[flag] = false;
        started.delete(ws);
        returnToEntertainment(ws);
    }

    // StatusUpdateAudioConnection with the phone's audio gone (the library's OnAudioDisconnectedWithFocus and
    // ...NoFocus): the attempt is dropped.
    function onAudioLost(ws) {
        if (!started.has(ws) && !hasFocus(ws)) {
            return;
        }
        cancelConnect(ws);
        audioSourceManager.cannotPlay(uiaId);
        if (hasFocus(ws)) {
            dialogs[flag] = true;
            sendContextChange(ws, uiaId, 'ErrorCondition');
            return;
        }
        started.delete(ws);
        protocol.sendIdle(ws, uiaId);
    }

    statusMenu.onConnectedAppChange((appName, available) => {
        if (appName === uiaId && !available) {
            statusMenu.connections().forEach(onAudioLost);
        }
    });

    function register() {
        audioSourceManager.register(uiaId, { uiaId, sendState: () => {}, open, deactivate });
    }

    return {
        dialogs,
        // Dialogs this application answers for the shared Global.Yes / Global.No, as [flag, handler] in the
        // order they are tried (commonApp.js).
        dialogAnswers: { yes: [[flag, dismissError]], no: [] },
        register,
        cancelConnect,
        handleSelect,
        handleSelectSource,
        dismissError,
        onAudioLost
    };
}

module.exports = { create };
