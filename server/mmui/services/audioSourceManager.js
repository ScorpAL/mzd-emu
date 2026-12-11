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

// source -> { sendState(ws), open(ws), deactivate(ws)?, uiaId? }: what the application sends when it becomes the active
// source (its messages, which load it in the GUI) and how it shows itself (its NowPlaying context).
const applications = {};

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

// The source went away while it played (the disc was ejected): the firmware pops the audio stack
// to the source before it (UIA_SYSTEM_AudioSourceManager_notifyAppAvailableStatusChanged, a User
// reason, 19a section 3.4; the exact rule is not decoded, EC 55). Returns false when there is none.
function fallback(ws, lost, options) {
    const { previous, broadcast } = slots();
    const source = [previous, broadcast].find(
        (candidate) => candidate !== lost && isUsable(candidate)
    );
    return source !== undefined && activate(ws, source, options);
}

// Boot: the firmware sends every UIA application to its Idle context. The GUI ignores it; it is
// sent for the applications the emulator has.
function preloadIdle(ws) {
    const apps = new Set([...IDLE_AT_BOOT, ...Object.keys(applications).map(uiaIdOf)]);
    apps.forEach((app) => protocol.sendIdle(ws, app));
}

module.exports = {
    SOURCES: SOURCES,
    register: register,
    slots: slots,
    sendStatus: sendStatus,
    activate: activate,
    resume: resume,
    fallback: fallback,
    preloadIdle: preloadIdle,
    // Forgets the registered applications (tests).
    reset: () => Object.keys(applications).forEach((source) => delete applications[source])
};
