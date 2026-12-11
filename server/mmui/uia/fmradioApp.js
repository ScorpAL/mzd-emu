const logger = require('../../logger');
const protocol = require('../protocol');
const navigationState = require('../state/navigationState');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const tuner = require('../services/tuner');
const radioCommon = require('./radioCommon');

const sendContextChange = protocol.sendContextChange;

// Counterpart of libjciuiafmradio.so (uiaid 13), the European first pass (design 17, section 5.1).
// The library is a thin client of the radio service (services/tuner.js): the GUI events become tuner
// requests, and the tuner's signals become the messages the GUI reads (radioCommon.js). Every key of
// every message is in server/testing/guiContract.js, written from jci/gui/apps/fmradio.
//
// Not emulated, each with its reason in routing.js: the presets (favorites are a later phase), the
// Auto Memory list and the genre seek (the firmware has them for the other regions, not for EU), HD
// radio, iTunes tagging and the Japanese lists, and the traffic announcement dialogs (which only the
// native side opens).

const UIA_ID = 'fmradio';

// The GUI connections that follow the tuner: every one that opened the application.
const clients = new Set();

function send(ws, msgId, payload) {
    radioCommon.sendMsg(ws, UIA_ID, msgId, payload);
}

function sendScanStatus(ws, scanOn) {
    send(ws, 'ScanStatus', { ScanOn: scanOn });
}

function sendTunerStatus(ws, state) {
    send(ws, 'RadioTunerStatus', radioCommon.buildTunerStatus(state));
}

// The GUI asks the DBAPI for the radio text when it gets any value but NONE. The value is the one of
// the text; which one the firmware sends after a tune is not known (emulator choice).
function sendMetaDataInformation(ws) {
    send(ws, 'MetaDataInformation', { metaDataStatus: 'PSD_TEXT_UPDATED' });
}

// The tuner's signals go to every connection that has the application open. The tuner status and the
// scan flag only while FM is the band that plays: the native client drops a status of another band
// (logs from a real car: "Rcvd band not AM or radio mode not on"). Once the tuner has settled on a
// station (not while it sweeps) the radio text is new, so the GUI is told to ask for it.
tuner.onChange((change) => {
    const state = tuner.getState();
    clients.forEach((ws) => {
        if (change.type === 'setting') {
            send(
                ws,
                'SettingStatus',
                radioCommon.buildSettingStatus(change.setting, state.settings[change.setting])
            );
        } else if (state.band === 'FM' && change.type === 'status') {
            sendTunerStatus(ws, state);
            if (['NORMAL_MODE', 'SCAN_RECEIVE_MODE'].includes(state.operationMode)) {
                sendMetaDataInformation(ws);
            }
        } else if (state.band === 'FM' && change.type === 'scan') {
            sendScanStatus(ws, state.scanOn);
        }
    });
});

// What the application sends when it becomes the source (SetNowPlayingContext, design 17, 4.3): the
// region, the settings (TA last: the GUI applies the last one to the TA button when NowPlaying
// opens), the scan flag, the tuner status and the metadata. Before it, the Radio_Mode request that
// makes FM the band that plays (logs from a real car: UIA_FMRADIO_Send_Radio_Mode, then
// UIA_FMRADIO_SendStreamStatus).
function sendState(ws) {
    tuner.setBand('FM');
    logger.info(UIA_ID, 'Radio_Mode band=FM');
    clients.add(ws);
    if (typeof ws.once === 'function') {
        ws.once('close', () => clients.delete(ws));
    }
    const state = tuner.getState();
    send(ws, 'RegionInformation', radioCommon.buildRegionInformation());
    ['AF_SETTING', 'REG_SETTING', 'TA_SETTING'].forEach((type) =>
        send(ws, 'SettingStatus', radioCommon.buildSettingStatus(type, state.settings[type]))
    );
    sendScanStatus(ws, state.scanOn);
    sendTunerStatus(ws, state);
    sendMetaDataInformation(ws);
}

function open(ws) {
    sendContextChange(ws, UIA_ID, 'NowPlaying');
}

// Entertainment source: the audio source manager opens the application with these two functions,
// and the Entertainment list shows the item once the application exists (statusMenu.js, EC 36).
function register() {
    statusMenu.implemented.fmradio = true;
    audioSourceManager.register('fmradio', { sendState, open });
}

function handleSelectStationList(ws) {
    sendContextChange(ws, UIA_ID, 'StationList');
    // The station list is the DBAPI's (dbapi/radioPlugin.js); the GUI asks for it when it is told that
    // the list is available (EC 19: the real unit goes through UPDATING, with a time that is not known).
    send(ws, 'StationListStatusInfo', { StationListStatus: 'AVAILABLE' });
}

function topContext() {
    const stack = navigationState.goBackStack;
    return stack.length > 0 ? stack[stack.length - 1] : undefined;
}

// SelectChangeGenre at the station list opens the genre list (GenreList, PUSH).
function handleSelectChangeGenre(ws) {
    const top = topContext();
    if (top && top.uiaId === UIA_ID && top.ctxtId === 'StationList') {
        sendContextChange(ws, UIA_ID, 'GenreList');
    } else {
        logger.info(UIA_ID, 'SelectChangeGenre outside the station list is not emulated');
    }
}

// A genre of the list (SelectStationAll is genre 0): back to the station list (POP), which the radio
// service answers with PtyStatus (libjciuiafmradio.so, ptyRequestCallback); the GUI then asks the
// DBAPI for the stations of that genre.
function pickGenre(ws, index) {
    const top = topContext();
    if (!top || top.uiaId !== UIA_ID || top.ctxtId !== 'GenreList') {
        logger.info(UIA_ID, 'A genre outside the genre list is not emulated');
    } else if (!Number.isInteger(index) || index < 0) {
        logger.warn(UIA_ID, 'Genre %s is not a genre index', index);
    } else {
        protocol.popContext(ws);
        send(ws, 'PtyStatus', { received_pty: index });
    }
}

// A station of the list: tune to it and go back to NowPlaying (PlaySelectedStation, POP).
function handleSelectStationName(ws, params) {
    const data = params && params.payload && params.payload.FMStationData;
    if (!data || typeof data.FMFrequency !== 'number') {
        logger.warn(UIA_ID, 'SelectStationName without a frequency');
    } else if (tuner.tuneTo(data.FMFrequency)) {
        protocol.popContext(ws);
    }
}

// The centre of the dial at the Tune screen (StationFrequencyShortPress): the table stays in the
// context with the stack action POP (libjciuiafmradio.so, decoded with the tool of
// fw-74.00.324A/analysis/tables/uia-decoder), so the screen below Tune is shown again.
function handleStationFrequencyShortPress(ws) {
    const top = topContext();
    if (top && top.uiaId === UIA_ID && top.ctxtId === 'Tune') {
        protocol.popContext(ws);
    } else {
        logger.info(UIA_ID, 'StationFrequencyShortPress outside the Tune screen is ignored');
    }
}

// TuneUp / TuneDown at the Tune screen: stepCount steps of the grid (Tune_Req(direction, steps)).
function handleTune(direction, params) {
    const count = params && params.payload && params.payload.stepCount;
    if (!tuner.step(direction, count)) {
        logger.warn(UIA_ID, 'Tune %s by %s steps ignored', direction, count);
    }
}

function setting(type, mode) {
    return () => tuner.setSetting(type, mode);
}

function toggleTrafficAlert() {
    const on = tuner.getState().settings.TA_SETTING === 'ON';
    tuner.setSetting('TA_SETTING', on ? 'OFF' : 'ON');
}

// Events of this application (libjciuiafmradio.so), dispatched by eventId.
const events = {
    // The source button: the parent of the source application is the Entertainment list
    // (SendIntentParent). The source keeps playing.
    SelectSource: (ws) => sendContextChange(ws, 'system', 'Entertainment'),
    // The Settings button: the Sound tab of Settings (SendGlobalIntentSettingTab, tab 9), on top of
    // the radio screen so that Back returns to it.
    SelectSettings: (ws) => sendContextChange(ws, 'audiosettings', 'SoundTab'),
    SelectTune: (ws) => sendContextChange(ws, UIA_ID, 'Tune'),
    SelectStationList: handleSelectStationList,
    SelectFMSettings: (ws) => sendContextChange(ws, UIA_ID, 'Settings'),
    SelectChangeGenre: handleSelectChangeGenre,
    SelectStationGenre: (ws, params) =>
        pickGenre(ws, params && params.payload && params.payload.genreName),
    SelectStationAll: (ws) => pickGenre(ws, 0),
    SelectStationName: handleSelectStationName,
    SelectSeekNext: () => tuner.seek('up'),
    SelectSeekPrevious: () => tuner.seek('down'),
    ForcedSeekNextStart: () => tuner.holdSeek('up'),
    ForcedSeekNextStop: () => tuner.releaseSeek('up'),
    ForcedSeekPreviousStart: () => tuner.holdSeek('down'),
    ForcedSeekPreviousStop: () => tuner.releaseSeek('down'),
    StationFrequencyShortPress: handleStationFrequencyShortPress,
    SelectScan: () => tuner.toggleScan(),
    TuneUp: (_ws, params) => handleTune('up', params),
    TuneDown: (_ws, params) => handleTune('down', params),
    TurnOnAF: setting('AF_SETTING', 'ON'),
    TurnOffAF: setting('AF_SETTING', 'OFF'),
    TurnOnREG: setting('REG_SETTING', 'ON'),
    TurnOffREG: setting('REG_SETTING', 'OFF'),
    SelectTrafficAlert: toggleTrafficAlert,
    SelectTrafficAlertOn: setting('TA_SETTING', 'ON'),
    SelectTrafficAlertOff: setting('TA_SETTING', 'OFF')
};

module.exports = {
    uiaId: UIA_ID,
    events: events,
    register: register,
    sendState: sendState,
    open: open
};
