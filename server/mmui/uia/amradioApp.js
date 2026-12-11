const logger = require('../../logger');
const protocol = require('../protocol');
const navigationState = require('../state/navigationState');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const tuner = require('../services/tuner');
const radioCommon = require('./radioCommon');

const sendContextChange = protocol.sendContextChange;

// Counterpart of libjciuiaamradio.so (uiaid 18), the European first pass (design 18). Like the FM
// application it is a thin client of the radio service (services/tuner.js); the decision table of
// the library is in fw-74.00.324A/analysis/18-am-radio.md. Every key of every message is in
// server/testing/guiContract.js, written from jci/gui/apps/amradio.
//
// The European AM band is long wave 153 to 279 kHz plus medium wave 531 to 1602 kHz; it has no RDS, so
// there is no station name, no PI code and no metadata (the DBAPI answers with empty texts). The list
// of the band is the Auto Memory list that the user fills with "Update station list".
//
// Not emulated, each with its reason in routing.js: the favorites, HD radio, iTunes tagging, the
// Japanese lists and the traffic alert dialog (US, Japan and the other regions of the firmware).

const UIA_ID = 'amradio';

// The GUI connections that follow the tuner: every one that opened the application.
const clients = new Set();

function send(ws, msgId, payload) {
    radioCommon.sendMsg(ws, UIA_ID, msgId, payload);
}

function sendScanStatus(ws, scanOn) {
    send(ws, 'ScanStatus', { ScanOn: scanOn });
}

// The AM application does not send the PI code (the GUI reads none).
function sendTunerStatus(ws, state) {
    send(ws, 'RadioTunerStatus', radioCommon.buildTunerStatus(state, { picode: false }));
}

// TAStatusInfo: the TA button of the NowPlaying screen (HandleRegion sends it on EU, SetTAOnOff on a
// change). The values are the strings of the GUI.
function sendTAStatus(ws, taSetting) {
    send(ws, 'TAStatusInfo', { taStatus: taSetting === 'ON' ? 'TA_ON' : 'TA_OFF' });
}

// AutoMStatusInfo: the state of the Auto Memory list, UPDATING while the tuner searches and AVAILABLE
// once the list is stored (the GUI asks the DBAPI for it then).
function sendAutoMStatus(ws, status) {
    send(ws, 'AutoMStatusInfo', { AutoMStatus: status });
}

// The tuner's signals go to every connection that has the application open, but the tuner status and
// the scan flag only while the AM band is the one that plays (the native client drops a status of
// another band, "Rcvd band not AM or radio mode not on").
tuner.onChange((change) => {
    const state = tuner.getState();
    clients.forEach((ws) => {
        if (change.type === 'setting') {
            if (change.setting === 'TA_SETTING') {
                sendTAStatus(ws, state.settings.TA_SETTING);
            }
        } else if (state.band === 'AM') {
            if (change.type === 'status') {
                sendTunerStatus(ws, state);
            } else if (change.type === 'scan') {
                sendScanStatus(ws, state.scanOn);
            } else if (change.type === 'autoMemory' && state.autoMemory.status !== 'NONE') {
                sendAutoMStatus(ws, state.autoMemory.status);
            }
        }
    });
});

// What the application sends when it becomes the source (SetNowPlayingContext): the region, the
// traffic alert state of the region, the scan flag and the tuner status. Before it, the Radio_Mode
// request that makes AM the band that plays.
function sendState(ws) {
    tuner.setBand('AM');
    logger.info(UIA_ID, 'Radio_Mode band=AM');
    clients.add(ws);
    if (typeof ws.once === 'function') {
        ws.once('close', () => clients.delete(ws));
    }
    const state = tuner.getState();
    send(ws, 'RegionInformation', radioCommon.buildRegionInformation());
    sendTAStatus(ws, state.settings.TA_SETTING);
    sendScanStatus(ws, state.scanOn);
    sendTunerStatus(ws, state);
}

function open(ws) {
    sendContextChange(ws, UIA_ID, 'NowPlaying');
}

// Entertainment source: the audio source manager opens the application with these two functions,
// and the Entertainment list shows the item once the application exists (statusMenu.js, EC 36).
function register() {
    statusMenu.implemented.amradio = true;
    audioSourceManager.register('amradio', { sendState, open });
}

function topContext() {
    const stack = navigationState.goBackStack;
    return stack.length > 0 ? stack[stack.length - 1] : undefined;
}

function isOnTop(ctxtId) {
    const top = topContext();
    return Boolean(top) && top.uiaId === UIA_ID && top.ctxtId === ctxtId;
}

// A screen of the application, opened from NowPlaying: the scan or seek that was on ends first
// (StopScanAndSeek) and the screen is pushed.
function openScreen(ctxtId) {
    return (ws) => {
        tuner.stopScanAndSeek();
        sendContextChange(ws, UIA_ID, ctxtId);
    };
}

// SelectSeekNext / SelectSeekPrevious: the scan flag goes off first (FrequencySeekNext), then the
// seek starts.
function seek(direction) {
    return (ws) => {
        sendScanStatus(ws, false);
        tuner.seek(direction);
    };
}

// UpdateAutoMemory: the Auto Memory update (UpdateStationList). The GUI shows its own "updating" row
// and waits for the status.
function handleUpdateAutoMemory() {
    tuner.updateAutoMemory();
}

// A station of the Auto Memory list: tune to it (PlaySelectedStation). At the list the target is
// NowPlaying with a PUSH, which is how the decision table has it; elsewhere the screen stays.
function handleSelectStationFrequency(ws, params) {
    const data = params && params.payload && params.payload.AMStationData;
    if (!data || typeof data.AMFrequency !== 'number') {
        logger.warn(UIA_ID, 'SelectStationFrequency without a frequency');
        return;
    }
    const fromList = isOnTop('AutoMemory');
    if (tuner.tuneTo(data.AMFrequency) && fromList) {
        sendContextChange(ws, UIA_ID, 'NowPlaying');
    }
}

// The frequency of the Tune screen was chosen (StationFrequencyShortPress): the table goes to
// NowPlaying with no stack action; the emulator shows the screen below Tune again (EC 46).
function handleStationFrequencyShortPress(ws) {
    if (isOnTop('Tune')) {
        protocol.popContext(ws);
    } else {
        logger.info(UIA_ID, 'StationFrequencyShortPress outside the Tune screen is ignored');
    }
}

// TuneUp / TuneDown at the Tune screen: stepCount steps of the grid (DBUS_TuneUp / TuneDown). The
// native side echoes StartTuneStepChange only for a request from the voice control.
function handleTune(direction, params) {
    const count = params && params.payload && params.payload.stepCount;
    if (!tuner.step(direction, count)) {
        logger.warn(UIA_ID, 'Tune %s by %s steps ignored', direction, count);
    }
}

// SelectTrafficAlertOn / SelectTrafficAlertOff (EU: TAOn / TAOff): the GUI decides from its own flag
// which one it sends. The setting is the radio service's, the same one the FM application shows;
// the tuner's signal sends TAStatusInfo.
function trafficAlert(mode) {
    return () => tuner.setSetting('TA_SETTING', mode);
}

// Events of this application (libjciuiaamradio.so), dispatched by eventId.
const events = {
    // The source button: the parent of the source application is the Entertainment list
    // (SendGlobalIntentParent). The source keeps playing.
    SelectSource: (ws) => sendContextChange(ws, 'system', 'Entertainment'),
    // The Settings button: the Sound tab of Settings (SendIntentSettingsTab, tab 9), on top of the
    // radio screen so that Back returns to it.
    SelectSettings: (ws) => sendContextChange(ws, 'audiosettings', 'SoundTab'),
    SelectTune: openScreen('Tune'),
    SelectAutoMemory: openScreen('AutoMemory'),
    UpdateAutoMemory: handleUpdateAutoMemory,
    SelectStationFrequency: handleSelectStationFrequency,
    StationFrequencyShortPress: handleStationFrequencyShortPress,
    SelectSeekNext: seek('up'),
    SelectSeekPrevious: seek('down'),
    ForcedSeekNextStart: () => tuner.holdSeek('up'),
    ForcedSeekNextStop: () => tuner.releaseSeek('up'),
    ForcedSeekPreviousStart: () => tuner.holdSeek('down'),
    ForcedSeekPreviousStop: () => tuner.releaseSeek('down'),
    SelectScan: () => tuner.toggleScan(),
    TuneUp: (_ws, params) => handleTune('up', params),
    TuneDown: (_ws, params) => handleTune('down', params),
    SelectTrafficAlertOn: trafficAlert('ON'),
    SelectTrafficAlertOff: trafficAlert('OFF')
};

module.exports = {
    uiaId: UIA_ID,
    events: events,
    register: register,
    sendState: sendState,
    open: open
};
