const logger = require('../../logger');
const protocol = require('../protocol');
const navigationState = require('../state/navigationState');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const discDrive = require('../services/discDrive');
const radioCommon = require('./radioCommon');

const sendContextChange = protocol.sendContextChange;

// Counterpart of libjciuiacd.so (uiaid 26), first pass: the audio CD. The library is a thin client of
// the disc unit (services/discDrive.js): the GUI events become requests to the drive, and the
// drive's signals become the messages the GUI reads. The decision table and the messages are in
// fw-74.00.324A/analysis/19a-cd-native-mmui.md, the GUI contract in 19b and server/testing/guiContract.js.
//
// Not emulated, each with its reason in routing.js: the data disc (MP3 files in folders: the folder
// list, the Data CD repeat and shuffle), the error dialogs, and the DVD unit. The owner's disc has no
// CD-Text, so no CurrentMetaData is sent: the GUI shows "Track n/N" only.

const UIA_ID = 'cd';
const DISC_TYPE = 'AudioCD';

// The wire frames of the application go to every GUI connection: the application's messages load it in
// the GUI at any time (the library sends them whenever its GUI part is initialised).
function connections() {
    return statusMenu.connections();
}

function send(ws, msgId, payload) {
    radioCommon.sendMsg(ws, UIA_ID, msgId, payload);
}

function toAll(msgId, payload) {
    connections().forEach((ws) => send(ws, msgId, payload));
}

// h/m/s of a number of seconds (CurrentTrackPlayStatus).
function clock(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec));
    return {
        hours: Math.floor(sec / 3600),
        minutes: Math.floor((sec % 3600) / 60),
        seconds: sec % 60
    };
}

function trackPayload(state) {
    return {
        status: {
            currentTrackNumber: state.track,
            length: clock(state.lengthSec),
            elapsed: clock(state.elapsedSec)
        }
    };
}

function operationPayload(state) {
    return { status: { operationStatus: state.operationStatus } };
}

function sendSettings(ws, state) {
    send(ws, 'RepeatSetting', { repeatSetting: state.repeat });
    send(ws, 'ShuffleSetting', { shuffleSetting: state.shuffle });
}

function notify(notification) {
    toAll('TimedSbn_Notification', { notification });
}

// What the application sends when it becomes the source (OnActivate, InitializeGui): the disc type,
// the repeat and shuffle settings, the number of tracks, the track and the state of the unit.
// SourceChange_Req goes to the unit first, which then plays.
function sendState(ws) {
    discDrive.selectSource();
    const state = discDrive.getState();
    send(ws, 'DiscType', { type: DISC_TYPE });
    sendSettings(ws, state);
    send(ws, 'TotalTrackNumber', { number: state.trackCount });
    send(ws, 'CurrentTrackPlayStatus', trackPayload(state));
    send(ws, 'OperationStatus', operationPayload(state));
}

function open(ws) {
    sendContextChange(ws, UIA_ID, 'NowPlaying', { payload: { diskType: DISC_TYPE } });
}

// Another source took over: Deactivate. The unit pauses by itself (it loses the audio focus).
function deactivate() {
    discDrive.releaseSource();
}

// Entertainment source: the audio source manager opens the application with these functions, and the
// Entertainment list shows the item once the application exists (statusMenu.js).
// The unit reports its state to a new GUI connection as soon as the CD item is shown (the library sends
// the Status signal at once; the first message also makes the GUI load the CD application, which
// takes a moment: a source switch that came while it loaded was lost in the browser, EC 56).
function greet(ws) {
    if (discDrive.isFitted()) {
        send(ws, 'OperationStatus', operationPayload(discDrive.getState()));
    }
}

function register() {
    statusMenu.implemented.cd = true;
    statusMenu.onNewConnection(greet);
    audioSourceManager.register(UIA_ID, { sendState, open, deactivate });
}

function topContext() {
    const stack = navigationState.goBackStack;
    return stack.length > 0 ? stack[stack.length - 1] : undefined;
}

// A disc loaded and the unit is in Standby with a known type: the library switches the source to the
// CD itself. With the focus when the Home or the Entertainment screen is shown ("Activating CD with
// Focus", Activate), otherwise in the background ("Activating CD in Background", IntentActivateBG):
// 19a section 3.3. The emulator takes the screen of the system application as the focus (EC 54).
function switchToCd() {
    connections().forEach((ws) => {
        const top = topContext();
        const withFocus = top === undefined || top.uiaId === 'system';
        audioSourceManager.activate(ws, UIA_ID, { background: !withFocus });
    });
}

// The disc is ejected while the CD plays: the source is lost, the CD screen is parked and the source
// before it takes over (19a section 3.4).
function onSourceLost() {
    connections().forEach((ws) => {
        const top = topContext();
        const onScreen = top !== undefined && top.uiaId === UIA_ID;
        discDrive.releaseSource();
        protocol.sendIdle(ws, UIA_ID);
        if (!audioSourceManager.fallback(ws, UIA_ID, { background: !onScreen }) && onScreen) {
            sendContextChange(ws, 'system', 'Entertainment');
        }
    });
}

let freshInsert = false;
let lastStatus = null;

// The unit's Status signal (UIA_CD_PlayStatusCb): the notifications of the status bar, the source
// switch of a fresh disc, and the OperationStatus message.
function onStatus(state) {
    const wasSelected = state.selected;
    const changed = state.operationStatus !== lastStatus;
    lastStatus = state.operationStatus;
    if (changed) {
        if (state.operationStatus === 'LoadingDisc') {
            freshInsert = true;
            toAll('ClearMetadata', {});
            notify('DiscInserted');
        } else if (state.operationStatus === 'ReadingDisc') {
            notify('DiscLoading');
        } else if (state.operationStatus === 'EjectingDisc') {
            notify('EjectingDisc');
            // EjectingDisc is not an available status: the CD item greys out and the source is lost.
            if (wasSelected) {
                onSourceLost();
            }
        } else if (state.operationStatus === 'DiscEjected') {
            freshInsert = false;
            notify('EjectedDisc');
        }
        toAll('OperationStatus', operationPayload(state));
    }
    if (
        state.operationStatus === 'Standby' &&
        state.discType === DISC_TYPE &&
        freshInsert &&
        !state.selected
    ) {
        freshInsert = false;
        switchToCd();
    }
}

discDrive.onChange((event) => {
    const state = discDrive.getState();
    if (event.type === 'status') {
        onStatus(state);
    } else if (event.type === 'track' && state.selected) {
        toAll('CurrentTrackPlayStatus', trackPayload(state));
    } else if (event.type === 'setting') {
        connections().forEach((ws) => sendSettings(ws, state));
    }
});

function requireDisc(action) {
    return (...args) => {
        if (!discDrive.hasDisc()) {
            logger.info(UIA_ID, 'No disc in the drive');
            return;
        }
        action(...args);
    };
}

// The track list (the current list of an audio CD): UserSelection tells the GUI what the list is, and
// the GUI then asks the APPSDK for its items (appsdk/services.js, cd.GetFolderContents_Req).
function openTrackList(ws) {
    const content = { Selection_Name: '', DiscIsCDDA: true, FolderIsRoot: true };
    sendContextChange(ws, UIA_ID, 'TrackList', { payload: { content } });
    send(ws, 'UserSelection', { content });
}

// A track of the list: the GUI sends the index of the item (0 is the first track). At the list the
// target is NowPlaying with a PUSH (19a); at NowPlaying the screen stays.
function handleSelectTrackNumber(ws, params) {
    const index = params && params.payload && params.payload.trackNumber;
    if (!Number.isInteger(index) || !discDrive.playTrack(index + 1)) {
        logger.warn(UIA_ID, 'SelectTrackNumber %s is not a track', index);
        return;
    }
    const top = topContext();
    if (top && top.uiaId === UIA_ID && top.ctxtId === 'TrackList') {
        open(ws);
    }
}

function payloadValue(params, key) {
    return params && params.payload ? params.payload[key] : undefined;
}

// The player buttons act on the CD only while it is the source.
function whileSource(action) {
    return (...args) => {
        if (discDrive.getState().selected) {
            action(...args);
        }
    };
}

// Events of this application (libjciuiacd.so), dispatched by eventId; the Global.* ones are the
// buttons of the player (routing.js sends them here).
const events = {
    // The source button: the parent of the source application is the Entertainment list. The source
    // keeps playing.
    SelectSource: (ws) => sendContextChange(ws, 'system', 'Entertainment'),
    // The equalizer button: the Sound tab of Settings (SendGlobalIntentSettingsTab), on top of the player.
    GoSettings: (ws) => sendContextChange(ws, 'audiosettings', 'SoundTab'),
    SelectTrackList: requireDisc(openTrackList),
    SelectTrackNumber: handleSelectTrackNumber,
    SelectRepeatMusic: (ws, params) =>
        discDrive.setRepeat(payloadValue(params, 'repeatMusicSetting')),
    SelectShuffleMusic: (ws, params) =>
        discDrive.setShuffle(payloadValue(params, 'shuffleMusicSetting')),
    HandleStartScan: () => discDrive.startScan(),
    HandleStopScan: () => discDrive.stopScan(),
    'Global.Pause': whileSource(() => discDrive.pause()),
    'Global.Resume': whileSource(() => discDrive.play()),
    'Global.Next': whileSource(() => discDrive.next()),
    'Global.Previous': whileSource(() => discDrive.previous()),
    'Global.Rewind': whileSource(() => discDrive.startRewind()),
    'Global.FastForward': whileSource(() => discDrive.startFastForward())
};

module.exports = {
    uiaId: UIA_ID,
    events: events,
    register: register,
    sendState: sendState,
    open: open,
    deactivate: deactivate
};
