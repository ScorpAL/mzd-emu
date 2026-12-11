const phoneApp = require('./phoneApp');

// Counterpart of libjciuiastitcher.so (uiaid 29). The Stitcher service lives on a paired phone
// (Bluetooth SPP / iAP, see jci/bds/BdsConfiguration.xml), and the emulator has no phone, so this
// application only reproduces what the car shows when Stitcher is selected and nothing answers.
//
// What the firmware does (read from the disassembly of libjciuiasystem.so and
// libjciuiastitcher.so; the screens come from jci/gui/apps/stitcher/js/stitcherApp.js):
//   1. SelectStitcher from the Entertainment list reaches UIA_SYSTEM_ActivateStitcher, which
//      focuses the Stitcher application.
//   2. The Stitcher application becomes the audio source (Activate: TellCommonWeCanPLAY) and shows the
//      "Loading" context (logo, spinner, an "Entertainment Menu" button that sends SelectSource) and asks
//      blm_ira_stitcher to connect to the phone (BLMSTITCHER_Connect, retried by ira_stitcher_Connect_cb).
//   3. When the connection fails it injects the event ErrorConditionReceived: with the focus the
//      "ErrorCondition" context opens with payload.errorID, one of MMUI_Stitcher_Possible_Errors:
//      NoConnection, ConnectionLost, MobileDeviceError, StitcherNotFound, NotLoggedIn; without the focus
//      the library sends the status bar notification TimedSbn_ErrorCondition and goes to Idle. Either way
//      it tells the audio source manager that it cannot play (the source before it takes over in the
//      background). The shared part is in phoneApp.js; the decoded table is in analysis 29.
//
// Checked on the car by the owner (2026-11-10):
//   - no phone connected by Bluetooth: touching Stitcher does not open the application; the system window "No Device
//     Connected" ("Would you like to connect a Device now?") appears with the buttons No and Connect. No closes it (back to the
//     Entertainment list); Connect closes it and opens Settings > Devices > Bluetooth (see systemApp.js, SelectConnect).
//   - a phone connected: the Loading screen (logo, spinner, big "Entertainment Menu" button), after 2-3 seconds the window
//     "Stitcher Not Found" ("Make sure the Stitcher application is installed on your mobile device.") with OK; OK goes to the
//     Entertainment list. (The service behind Stitcher is gone since 2023, so the phone cannot answer.)
// Not checked: Back / Home during Loading, a phone with the Stitcher application installed.
//
// The firmware decides this in the system application (UIA_SYSTEM_IsAudioNotConnected selects UIA_SYSTEM_JumpToNoDevice);
// the emulator's version of that rule is services/connectedApps.js (selectOutcome) and services/phoneLink.js.
const config = {
    // Shown after the failed connection.
    errorId: 'StitcherNotFound',
    // How long "Loading" stays before the error appears. 0 shows the error at once.
    connectTimeoutMs: 2500
};

const app = phoneApp.create({
    uiaId: 'stitcher',
    startContext: 'Loading',
    config,
    flag: 'errorActive',
    errorPayload: () => ({ errorID: config.errorId }),
    notification: () => ({
        msgId: 'TimedSbn_ErrorCondition',
        params: { payload: { errorID: config.errorId } }
    })
});

const events = {
    SelectStitcher: (ws) => app.handleSelect(ws),
    SelectSource: (ws) => app.handleSelectSource(ws)
};

module.exports = {
    uiaId: 'stitcher',
    config: config,
    dialogs: app.dialogs,
    dialogAnswers: app.dialogAnswers,
    events: events,
    register: app.register,
    cancelConnect: app.cancelConnect,
    handleSelectStitcher: app.handleSelect,
    handleSelectSource: app.handleSelectSource,
    dismissError: app.dismissError,
    onAudioLost: app.onAudioLost
};
