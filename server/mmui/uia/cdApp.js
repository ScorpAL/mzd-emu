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
// list, the Data CD repeat and shuffle), the error dialogs, and the DVD unit. A typical audio disc has no
// CD-Text, so no CurrentMetaData is sent: the GUI shows "Track n/N" only.

const UIA_ID = 'cd';
let lastMetadata = null;
const DISC_TYPES = ['AudioCD', 'DataCD'];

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

// The tags of the file that plays (a data disc only; the audio CD has no CD-Text). The GUI reads the
// four lines of the Now Playing screen and ignores the genre.
function sendMetadata(ws, state) {
    const metadata = discDrive.metadata();
    if (metadata) {
        const { songName, artistName, albumName, folderName } = metadata;
        send(ws, 'ClearMetadata', {});
        send(ws, 'CurrentMetaData', {
            status: { trackMetadata: { songName, artistName, albumName, folderName } }
        });
    }
    lastMetadata = metadata ? `${state.track}|${JSON.stringify(metadata)}` : null;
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
    send(ws, 'DiscType', { type: state.discType });
    sendSettings(ws, state);
    send(ws, 'TotalTrackNumber', { number: state.trackCount });
    sendMetadata(ws, state);
    send(ws, 'CurrentTrackPlayStatus', trackPayload(state));
    send(ws, 'OperationStatus', operationPayload(state));
}

function open(ws) {
    sendContextChange(ws, UIA_ID, 'NowPlaying', {
        payload: { diskType: discDrive.getState().discType }
    });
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

// The disc is ejected while the CD is the source: the first status of the eject (EjectingDisc, the drive
// ready and the CD service running) sets the disconnect reason to User and x_status_menu reports
// StatusUpdateAudio(stopped, takeFocus, User): the manager activates the source before the CD at once,
// with the screen when the CD screen is on top (takeFocus), else in the background, and shows no
// dialog (analysis 30 section 1.4; the dialogs belong to the System reason: drive not ready or CD
// service stopped, which the emulator has no input for). Nothing is sent again at DiscEjected.
function onSourceLost() {
    discDrive.releaseSource();
    audioSourceManager.sourceLost(UIA_ID, { reason: 'User' });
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
        DISC_TYPES.includes(state.discType) &&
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
        const metadata = discDrive.metadata();
        if (metadata && lastMetadata !== `${state.track}|${JSON.stringify(metadata)}`) {
            connections().forEach((ws) => sendMetadata(ws, state));
        }
        toAll('CurrentTrackPlayStatus', trackPayload(state));
    } else if (event.type === 'content' && state.selected) {
        toAll('TotalTrackNumber', { number: state.trackCount });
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

// ---- the lists of a data disc (the unit's UserSelection answers, 23a) ----

function requireData(action) {
    return (...args) => {
        if (discDrive.getState().discType !== 'DataCD') {
            logger.info(UIA_ID, 'No data disc in the drive');
            return;
        }
        action(...args);
    };
}

// What the list is: the name of its folder, whether it is the root, and that it is not an audio CD.
function contentPayload() {
    const { name, isRoot } = discDrive.browseInfo();
    return { content: { Selection_Name: name, DiscIsCDDA: false, FolderIsRoot: isRoot } };
}

// The folder of the list changed: the unit tells the GUI (UserSelection), which asks for the list.
function sendUserSelection(ws) {
    const payload = contentPayload();
    const top = topContext();
    if (top && top.uiaId === UIA_ID && top.ctxtId === 'ContentList') {
        top.params = { payload };
    }
    send(ws, 'UserSelection', payload);
}

function openContentList(ws) {
    const payload = contentPayload();
    sendContextChange(ws, UIA_ID, 'ContentList', { payload });
    send(ws, 'UserSelection', payload);
}

function handleSelectFolderName(ws, params) {
    const index = payloadValue(params, 'folderIndex');
    if (discDrive.browseInto(index)) {
        sendUserSelection(ws);
    } else {
        logger.warn(UIA_ID, 'SelectFolderName %s is not a folder', index);
    }
}

function handleSelectAudioFileName(ws, params) {
    const index = payloadValue(params, 'audioFileIndex');
    if (discDrive.playFile(index)) {
        open(ws);
    } else {
        logger.warn(UIA_ID, 'SelectAudioFileName %s is not a file', index);
    }
}

// Back inside the list: from a folder it goes up one level and stays (FolderUp); from the root the
// ordinary pop of the stack leaves the list (19a). True when it handled the event.
function handleGoBack(ws) {
    const top = topContext();
    if (!top || top.uiaId !== UIA_ID || top.ctxtId !== 'ContentList') {
        return false;
    }
    if (discDrive.getState().discType !== 'DataCD' || discDrive.browseInfo().isRoot) {
        return false;
    }
    discDrive.browseUp();
    sendUserSelection(ws);
    return true;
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
    SelectRootFolder: requireData((ws) => {
        discDrive.browseRoot();
        openContentList(ws);
    }),
    SelectCurrentFolder: requireData((ws) => {
        discDrive.browsePlaying();
        openContentList(ws);
    }),
    SelectFolderName: requireData(handleSelectFolderName),
    SelectAudioFileName: requireData(handleSelectAudioFileName),
    SelectRepeatData: (ws, params) =>
        discDrive.setRepeat(payloadValue(params, 'repeatDataSetting')),
    SelectShuffleData: (ws, params) =>
        discDrive.setShuffle(payloadValue(params, 'shuffleDataSetting')),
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
    // The player buttons that every source answers while it plays (dispatcher.js).
    sharedEvents: ['Global.Pause', 'Global.Resume', 'Global.Next', 'Global.Previous'],
    register: register,
    sendState: sendState,
    open: open,
    handleGoBack: handleGoBack,
    deactivate: deactivate
};
