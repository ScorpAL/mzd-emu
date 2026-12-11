const logger = require('../../logger');
const protocol = require('../protocol');
const navigationState = require('../state/navigationState');
const settings = require('./settings');
const statusMenu = require('./statusMenu');

// Counterpart of the audio source manager of libjciuiasystem.so (UIA_SYSTEM_AudioSourceManager_*
// in the owner's logs): it knows which entertainment source is playing, which one played before,
// and which radio band was heard last, and it switches sources.
//
// The three slots are the real triple VBS_AM_SetLastMode(activeSource, prevSource,
// broadcastSource) (logs: [ANDROIDAUTO, USBA, FM]; "setLastModeStack usba, fmradio, fmradio").
// The firmware default is FM in all three, and a source it does not know is forced to FM
// (UIA_SYSTEM_VBS_AM_GetLastMode / SetLastMode). They are kept in the user settings
// (settings.currentSettings.lastAudioSources, EC 33), so the next start resumes the same source.
//
// The sources are the applications fmradio, amradio, cd, auxin, btaudio and the two USB sockets usba
// and usbb (the firmware's names: "setLastModeStack usba, ..."; both are served by the usbaudio
// application). Each application
// registers itself with register(); until it does, its source cannot be opened (statusMenu.js
// keeps its item Unavailable, and the Entertainment list click answers with the "source not
// available" notification).

const sendContextChange = protocol.sendContextChange;

const SOURCES = ['fmradio', 'amradio', 'cd', 'auxin', 'btaudio', 'usba', 'usbb'];

// The id the GUI uses for the source (audioSourceId in the Entertainment list of systemApp.js).
const GUI_SOURCE_IDS = {
    fmradio: 'FMRadio',
    amradio: 'AMRadio',
    cd: 'CD',
    auxin: 'AuxIn',
    btaudio: 'BTAudio',
    usba: 'USB_A',
    usbb: 'USB_B'
};

// Applications that get a ctxtChg <app>/Idle at boot although they are no source (the firmware
// sends it to every UIA application; the logs name these among the ones the emulator has).
const IDLE_AT_BOOT = ['stitcher'];

// How long the manager waits for a source that was lost with the System reason to come back
// (waitForReconnect: UIA_SYSTEM_ReconnectTimer_start with 0x7530 = 30 s for the CD, AUX, DVD, TV and the
// USB audio application, 60 s for the two USB sockets and the phone projections, the BT time for the
// phone sources; the radios have no wait). Only the CD loses its source with the System reason
// here (17 section 4.10, EC 79), so only its time is listed.
const config = { reconnectMs: { cd: 30000 } };

// The screens that UIA_COMMON_IsEntertainmentScreenOnFocus accepts (lookupTable_EntertainmentScreens of
// libjciuiacommon.so): every context of an entertainment application and three system contexts.
const ENTERTAINMENT_APPS = [
    'aharadio',
    'amradio',
    'auxin',
    'btaudio',
    'cd',
    'dvd',
    'fmradio',
    'pandora',
    'satradio',
    'stitcher',
    'tv',
    'usbaudio',
    'dab',
    'xmaudio'
];
const ENTERTAINMENT_SYSTEM_CONTEXTS = ['Entertainment', 'SourceReconnect', 'SourceReconnectFailed'];

// source -> { sendState(ws), open(ws), deactivate(ws)?, uiaId? }: what the application sends when it becomes the active
// source (its messages, which load it in the GUI) and how it shows itself (its NowPlaying context).
const applications = {};

// The source that was lost with the System reason and may come back: { source, timer, index }, where
// index is the place of its screens in the back stack.
let reconnecting = null;

function register(source, application) {
    if (!SOURCES.includes(source)) {
        throw new Error(`Not an audio source: ${source}`);
    }
    applications[source] = application;
}

// The UIA application of a source: its own name unless the application says another (the two USB
// sources are one application, usbaudio).
function uiaIdOf(source) {
    return (applications[source] && applications[source].uiaId) || source;
}

function hasApplication(source) {
    return Object.hasOwn(applications, source);
}

// { active, previous, broadcast }; a value that is no source is read as FM.
function slots() {
    const saved = Array.isArray(settings.currentSettings.lastAudioSources)
        ? settings.currentSettings.lastAudioSources
        : [];
    const [active, previous, broadcast] = [0, 1, 2].map((i) =>
        SOURCES.includes(saved[i]) ? saved[i] : 'fmradio'
    );
    return { active, previous, broadcast };
}

// The update rule is read from the end states in the logs, not from a table (emulator choice,
// EC 6): a new source pushes the active one to "previous", and the last radio band heard is the
// broadcast source.
function remember(source) {
    const { active, previous, broadcast } = slots();
    settings.currentSettings.lastAudioSources = [
        source,
        source === active ? previous : active,
        source === 'fmradio' || source === 'amradio' ? source : broadcast
    ];
    settings.saveUserSettings();
}

function sendSystemMsg(ws, msgId, payload) {
    ws.send(JSON.stringify({ msgType: 'msg', uiaId: 'system', msgId: msgId, params: { payload } }));
    logger.debug('audio', 'Sent message msgId=%s', msgId);
}

// Marks the playing item of the Entertainment list.
function sendStatus(ws, source = slots().active) {
    sendSystemMsg(ws, 'StatusUpdateAudioSource', {
        statusAudio: { audioSource: GUI_SOURCE_IDS[source], audioActive: 'Play' }
    });
}

// A source can be opened when its item is available and its application exists.
function isUsable(source) {
    return SOURCES.includes(source) && statusMenu.isAvailable(source) && hasApplication(source);
}

// Opens a source: its NowPlaying screen on an empty back stack (the stack semantics of the
// native Activate, EC 3). Returns false when it could not be opened.
//
// Wire order (EC 14): the messages of the application (the first one loads it in the GUI),
// StatusUpdateAudioSource, then the context change. The firmware logs the tuner side first
// (Send_Radio_Mode, then StatusUpdateAudio, then ctxtChg <app>/NowPlaying); the GUI messages are
// not in the logs. The tuner of the radio applications is set by their own sendState.
function activate(ws, source, { background = false } = {}) {
    if (!SOURCES.includes(source)) {
        return false;
    }
    if (!statusMenu.isAvailable(source)) {
        // The GUI has no text for FM, AM and AUX, only for the sources that need a phone (EC 7).
        logger.info('audio', '%s is not available', source);
        sendSystemMsg(ws, 'TimedSBN_SourceNotAvailable', { audioSource: GUI_SOURCE_IDS[source] });
        return false;
    }
    if (!hasApplication(source)) {
        logger.info('audio', '%s is not emulated: application not emulated yet', source);
        return false;
    }
    endReconnect(background);
    const before = slots().active;
    remember(source);
    // The source that played before is told to stop (Deactivate) and, on the screen, parked (Idle, EC 12).
    if (before !== source && hasApplication(before)) {
        if (applications[before].deactivate) {
            applications[before].deactivate(ws);
        }
        if (!background && uiaIdOf(before) !== uiaIdOf(source)) {
            protocol.sendIdle(ws, uiaIdOf(before));
        }
    }
    if (background) {
        // IntentActivateBG (libjciuiacd.so: a disc inserted while another screen is shown): the audio
        // changes, the screen and its back stack stay (EC 54).
        applications[source].sendState(ws);
        sendStatus(ws, source);
        return true;
    }
    navigationState.goBackStack = [];
    applications[source].sendState(ws);
    sendStatus(ws, source);
    applications[source].open(ws);
    return true;
}

// Home > Entertainment: the firmware opens the source that was active, and when that is not
// possible the one before it, then the last radio (SelectEntertainment@HomeScreen:
// ActivateActiveOrLastAudio). With no usable source it returns false and the caller opens the
// Entertainment list (what the firmware does then is not known, EC 13).
function resume(ws) {
    const { active, previous, broadcast } = slots();
    const source = [active, previous, broadcast].find(isUsable);
    return source !== undefined && activate(ws, source);
}

// The source before the lost one takes over: the firmware's activatePrevious (the previous source
// when it is available, else the last radio, else FM; 17 section 4.10). Returns false when there is none.
// The screen changes only for `background: false`.
function fallback(ws, lost, options) {
    const { previous, broadcast } = slots();
    const source = [previous, broadcast].find(
        (candidate) => candidate !== lost && isUsable(candidate)
    );
    return source !== undefined && activate(ws, source, options);
}

function connections() {
    return statusMenu.connections();
}

function topContext() {
    const stack = navigationState.goBackStack;
    return stack.length > 0 ? stack[stack.length - 1] : undefined;
}

function isEntertainmentScreen(context) {
    return (
        context !== undefined &&
        (ENTERTAINMENT_APPS.includes(context.uiaId) ||
            (context.uiaId === 'system' && ENTERTAINMENT_SYSTEM_CONTEXTS.includes(context.ctxtId)))
    );
}

// Takes the screens of an application out of the back stack (its context goes to Idle with CLEAR) and
// returns the place of the first one, or -1.
function dropFromStack(uiaId) {
    const stack = navigationState.goBackStack;
    let first = -1;
    for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].uiaId === uiaId) {
            stack.splice(i, 1);
            first = i;
        }
    }
    return first;
}

// The screen of the source that took over in the background goes where the screens of the lost one
// were, so that going back from the screen on top shows the source that plays now (EC 80).
function putNowPlayingAt(index) {
    const { active } = slots();
    const entry = protocol.captureContext(applications[active].open);
    if (entry) {
        const stack = navigationState.goBackStack;
        stack.splice(Math.min(index, stack.length), 0, entry);
    }
}

// An audio source reported that it stopped (StatusUpdateAudio with audio status 0), or its device is
// gone. The firmware (UIA_SYSTEM_AudioSourceManager_notifyAppStatusUpdated, 17 section 4.10):
//  - the application goes to Idle and its screens leave the stack;
//  - reason User: the source before it takes over at once (activatePrevious), with the screen when
//    the lost application had it (takeFocus), in the background otherwise;
//  - reason System: nothing takes over; the manager waits for the source to come back
//    (waitForReconnect), shows the dialog "Verifying ... to Resume Playback" when an entertainment
//    screen is shown, and when the time is over the source before it takes over in the background.
// With the User reason and no source to take over the screen shows the Entertainment list (EC 55).
function sourceLost(source, { reason = 'User' } = {}) {
    const uiaId = uiaIdOf(source);
    const top = topContext();
    const focus = top !== undefined && top.uiaId === uiaId;
    const entertainmentOnScreen = isEntertainmentScreen(top);
    const index = dropFromStack(uiaId);
    const all = connections();
    all.forEach((ws) => protocol.sendIdle(ws, uiaId));
    if (reason === 'System') {
        startReconnect(source, index, entertainmentOnScreen);
        return;
    }
    const taken = all.map((ws) => fallback(ws, source, { background: !focus })).some(Boolean);
    if (taken && !focus && index >= 0) {
        putNowPlayingAt(index);
    } else if (!taken && focus) {
        all.forEach((ws) => sendContextChange(ws, 'system', 'Entertainment'));
    }
}

function reconnectPayload(source) {
    return { payload: { audioSource: GUI_SOURCE_IDS[source] } };
}

function startReconnect(source, index, entertainmentOnScreen) {
    const ms = config.reconnectMs[source];
    if (ms === undefined) {
        logger.info('audio', '%s has no reconnect wait: nothing takes over', source);
        return;
    }
    endReconnect(true);
    const timer = setTimeout(() => expireReconnect(), ms);
    if (typeof timer.unref === 'function') {
        timer.unref();
    }
    reconnecting = { source, timer, index };
    logger.info('audio', 'Waiting %d ms for %s to come back', ms, source);
    if (entertainmentOnScreen) {
        connections().forEach((ws) =>
            sendContextChange(ws, 'system', 'SourceReconnect', reconnectPayload(source))
        );
    }
}

// The wait is over, by the timer, or because a source was activated (activate: the firmware's
// ReconnectTimer_stop and SourceReconnectSuccess). The dialog goes; a background activation shows the
// Entertainment list in its place (SourceReconnectSuccess at SourceReconnect: IntentReconnectSuccessBG
// => Entertainment). A foreground one shows its own screen.
function endReconnect(background) {
    if (!reconnecting) {
        return;
    }
    clearTimeout(reconnecting.timer);
    reconnecting = null;
    const top = topContext();
    if (top && top.uiaId === 'system' && top.ctxtId === 'SourceReconnect') {
        navigationState.goBackStack.pop();
        if (background) {
            connections().forEach((ws) => sendContextChange(ws, 'system', 'Entertainment'));
        }
    }
}

// OnReconnectTimerExpiry: the source before the lost one takes over in the background (the lost one
// is deactivated) and the failure dialog opens when an entertainment screen shows the wait or the
// list (SourceReconnectFailure: PUSH at Entertainment, replaces SourceReconnect; the event's sender is
// not decoded, EC 79). Anywhere else the firmware shows only a status bar notification (not emulated).
function expireReconnect() {
    const { source, index } = reconnecting;
    reconnecting = null;
    const all = connections();
    const taken = all.map((ws) => fallback(ws, source, { background: true })).some(Boolean);
    if (taken && index >= 0) {
        putNowPlayingAt(index);
    }
    const top = topContext();
    if (
        !top ||
        top.uiaId !== 'system' ||
        !['SourceReconnect', 'Entertainment'].includes(top.ctxtId)
    ) {
        logger.info('audio', 'Reconnect of %s failed: no dialog on this screen', source);
        return;
    }
    if (top.ctxtId === 'SourceReconnect') {
        navigationState.goBackStack.pop();
    }
    all.forEach((ws) =>
        sendContextChange(ws, 'system', 'SourceReconnectFailed', reconnectPayload(source))
    );
}

// The button of the wait dialog (SelectEntertainmentMenu) and the OK of the failure dialog (Global.Yes
// and the other cancel events) show the Entertainment list in place of the dialog. True when the
// dialog was the screen on top.
function leaveReconnectDialog(ws, dialog) {
    const top = topContext();
    if (!top || top.uiaId !== 'system' || top.ctxtId !== dialog) {
        return false;
    }
    navigationState.goBackStack.pop();
    const below = topContext();
    if (below && below.uiaId === 'system' && below.ctxtId === 'Entertainment') {
        sendContextChange(ws, 'system', 'Entertainment', below.params, below.contextSeq, true);
    } else {
        sendContextChange(ws, 'system', 'Entertainment');
    }
    return true;
}

// Boot: the firmware sends every UIA application to its Idle context. The GUI ignores it; it is
// sent for the applications the emulator has.
function preloadIdle(ws) {
    const apps = new Set([...IDLE_AT_BOOT, ...Object.keys(applications).map(uiaIdOf)]);
    apps.forEach((app) => protocol.sendIdle(ws, app));
}

module.exports = {
    SOURCES: SOURCES,
    config: config,
    register: register,
    slots: slots,
    sendStatus: sendStatus,
    activate: activate,
    resume: resume,
    fallback: fallback,
    sourceLost: sourceLost,
    leaveReconnectDialog: leaveReconnectDialog,
    isReconnecting: () => reconnecting !== null,
    preloadIdle: preloadIdle,
    // Forgets the registered applications (tests).
    reset: () => {
        Object.keys(applications).forEach((source) => delete applications[source]);
        if (reconnecting) {
            clearTimeout(reconnecting.timer);
        }
        reconnecting = null;
    }
};
