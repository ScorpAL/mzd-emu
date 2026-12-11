const phoneApp = require('./phoneApp');
const ahaService = require('../services/ahaService');

// Counterpart of libjciuiaaharadio.so (uiaid 30): the Aha Radio application, PARTLY emulated. Aha is an
// internet radio that the head unit shows from an application on the phone (Bluetooth audio plus a data link,
// blm_ira_aha and offboard_service). The emulator has no phone application and the Aha service itself is gone,
// so it reproduces what the head unit does by itself and stops where the phone would have to answer:
//   - the click in the Entertainment list (SelectAhaRadio): the system's row opens the application, which
//     becomes the audio source and shows the SplashScreen (the logo, a spinner and the "Audio Sources"
//     button); the No Device window or the alert come from the system's row (services/connectedApps.js);
//   - the phone application does not answer: the ErrorCondition dialog with the reason of the emulator's
//     panel input (services/ahaService.js), OK leaves to the Entertainment list; the previous source plays on;
//   - the phone's audio goes away while Aha is open: ErrorCondition without a reason (the GUI shows its
//     default text), or Idle when Aha has no focus.
// There are no station lists, no stream and no player: nothing the phone would send is invented. The decoded
// table and the evidence are in fw-74.00.324A/analysis/29-aha-application.md; the generic part, shared with
// Stitcher, is in phoneApp.js.

// The notification of an error that arrives while Aha has no focus (UIA_AHARADIO_SBNErrorCondition 0x48a0):
// the message depends on the reason; the GUI shows a timed status bar notification.
const NOTIFICATION_OF_REASON = {
    MobileDeviceError: 'TimedSbn_ErrorMobileDevice',
    NoNetworkAvailable: 'TimedSbn_ErrorNoNetworkConnection',
    AhaMaintenance: 'TimedSbn_ErrorMaintenance',
    ConnectionLost: 'TimedSbn_ErrorNetworkConnectionLost'
};

// How long the SplashScreen stays before the phone's error arrives. The real time depends on the phone; the
// 2 to 3 seconds were seen for Stitcher on a real car (EC 85).
const config = { connectTimeoutMs: 2500 };

const app = phoneApp.create({
    uiaId: 'aharadio',
    startContext: 'SplashScreen',
    config,
    flag: 'ahaErrorActive',
    errorPayload: () => ({ errorReason: ahaService.connectReason() }),
    // Every other reason shows the mobile device error (the default branch of the firmware's switch).
    notification: () => ({
        msgId: NOTIFICATION_OF_REASON[ahaService.connectReason()] || 'TimedSbn_ErrorMobileDevice',
        params: {}
    })
});

// Events of this application (see docs/NATIVE_MAP.md), dispatched by eventId. SelectAhaRadio is the Entertainment
// list's event; routing.js hands it over from the system application.
const events = {
    SelectAhaRadio: (ws) => app.handleSelect(ws),
    SelectSource: (ws) => app.handleSelectSource(ws)
};

module.exports = {
    uiaId: 'aharadio',
    config: config,
    dialogs: app.dialogs,
    dialogAnswers: app.dialogAnswers,
    events: events,
    register: app.register,
    cancelConnect: app.cancelConnect,
    handleSelectAhaRadio: app.handleSelect,
    handleSelectSource: app.handleSelectSource,
    dismissError: app.dismissError,
    onAudioLost: app.onAudioLost
};
