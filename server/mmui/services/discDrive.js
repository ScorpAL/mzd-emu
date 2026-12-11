const logger = require('../../logger');
const settings = require('./settings');
const vehicleState = require('./vehicleState');
const { loadFixture } = require('../../fixtures');

// Stand-in for the disc unit and the service in front of it (svcjcicd.so, D-Bus com.jci.CD): the
// drive state that libjciuiacd.so reads (Cd_Ready_Status, Operation_status, Operation_errors,
// Disc_type), the playback of a disc and its repeat and shuffle settings. Whether the unit is fitted
// is the vehicle profile (signals.cdDvdUnit.dvdConfigStatus); whether a disc lies in the drive is
// the emulator controls panel (controlPanel.js). Analysis: fw-74.00.324A/analysis/19a to 19c, 20b, 20c.
//
// The disc: the panel says which disc the user wants (`setDisc`), the drive takes the time the
// real unit took in the owner's logs (b4: Ejecting, 1.6 s, Ejected, 0.6 s, Loading, 1.7 s, Reading,
// 3.5 s, Standby; the disc type arrives 0.03 s after Standby): rounded here (emulator choice, EC 47).
// A wish made while the drive is moving waits for it to stop (EC 48). The wish is kept in the user
// settings (`cdDisc`, EC 49); the start state is that disc in Standby, with no source switch.
//
// Playback is not in the logs (nothing was played): the unit plays by itself when the CD becomes
// the source (svcjcicd.so calls VBS_CD_PlayRequest once it has the audio focus), the track clock
// ticks once a second, a track ends into the next one, the end of the disc stops the unit on track 1,
// Previous restarts a track that has played more than 3 s, a hold of the buttons winds 10 s a tick,
// scan plays 10 s of each track (EC 50-52). The emulator has no sound.
//
// It tells its listeners what changed:
//   { type: 'status' }   ready, operation status, error or disc type changed (the Status signal)
//   { type: 'track' }    the track or the elapsed time changed (Track_Play_Status)
//   { type: 'setting' }  repeat or shuffle changed
//   { type: 'wish' }     the disc the user wants changed (the control panel shows it)
//   { type: 'source' }   the CD became or stopped being the source (selected)

// Emulator choices (EC 47, 50-52): the unit's timing is from the logs, rounded.
const config = {
    ejectingMs: 1600,
    ejectedToLoadingMs: 600,
    loadingMs: 1700,
    readingMs: 3500,
    typeAfterStandbyMs: 30,
    // The source change request is answered, then the unit plays.
    sourceChangeMs: 200,
    tickMs: 1000,
    previousRestartSec: 3,
    windSec: 10,
    scanSec: 10
};

const DISCS = ['none', 'audioCd'];
const REPEATS = ['RepeatOff', 'RepeatTrack'];
const SHUFFLES = ['ShuffleOff', 'ShuffleDisk'];

const listeners = new Set();
let state = null;
let timer = null;
let tickTimer = null;
let discData = null;

function emit(event) {
    listeners.forEach((listener) => listener(event));
}

function isFitted() {
    return vehicleState.current().derived.cdDvdUnit.cdAvailable;
}

function fakeDisc() {
    discData = discData || loadFixture('cd-disc').disc;
    return discData;
}

function ensure() {
    if (!state) {
        const saved = DISCS.includes(settings.currentSettings.cdDisc)
            ? settings.currentSettings.cdDisc
            : 'none';
        const present = saved !== 'none' && isFitted();
        state = {
            // EC 47: the unit is ready when the emulator starts (no ACC OFF, no 21 s start).
            ready: true,
            operationStatus: present ? 'Standby' : 'NoStatus',
            operationError: 'ErrorNone',
            discType: present ? 'AudioCD' : 'Unknown',
            disc: present ? saved : 'none',
            target: saved,
            moving: false,
            selected: false,
            track: 1,
            elapsedSec: 0,
            repeat: 'RepeatOff',
            shuffle: 'ShuffleOff',
            scanOn: false,
            // The order the shuffle plays the tracks in (EC 52); the position in it.
            order: [],
            orderIndex: 0
        };
    }
    return state;
}

function tracks() {
    return state.disc === 'none' ? [] : fakeDisc().tracks;
}

function lengthSec(track = state.track) {
    const found = tracks().find((candidate) => candidate.number === track);
    return found ? found.durationSec : 0;
}

function getState() {
    ensure();
    return {
        fitted: isFitted(),
        ready: state.ready,
        operationStatus: state.operationStatus,
        operationError: state.operationError,
        discType: state.discType,
        disc: state.disc,
        target: state.target,
        moving: state.moving,
        selected: state.selected,
        track: state.track,
        trackCount: tracks().length,
        elapsedSec: state.elapsedSec,
        lengthSec: lengthSec(),
        repeat: state.repeat,
        shuffle: state.shuffle,
        scanOn: state.scanOn
    };
}

// What the CD item of the Entertainment list needs (UIA_CD_PlayStatusCb, 19a section 2.1 step 4): the
// unit is ready, there is no error, the disc is not a DVD, and the operation status is one of the
// states that the firmware calls available.
const AVAILABLE_STATUSES = [
    'Playing',
    'Paused',
    'Rewind',
    'FastForward',
    'TrackChanged',
    'FolderChanged',
    'Scanning',
    'Standby'
];

function isReady() {
    ensure();
    return isFitted() && state.ready;
}

function isAvailable() {
    ensure();
    return (
        isFitted() &&
        state.ready &&
        state.operationError === 'ErrorNone' &&
        AVAILABLE_STATUSES.includes(state.operationStatus)
    );
}

function hasDisc() {
    ensure();
    return state.disc !== 'none';
}

function persist() {
    if (settings.currentSettings.cdDisc !== state.target) {
        settings.currentSettings.cdDisc = state.target;
        settings.saveUserSettings();
    }
}

function later(ms, action) {
    clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        action();
    }, ms);
    timer.unref();
}

function setStatus(operationStatus, extra = {}) {
    Object.assign(state, { operationStatus }, extra);
    emit({ type: 'status' });
}

// ---- the clock of the track ----

function stopClock() {
    clearTimeout(tickTimer);
    tickTimer = null;
}

// One tick after another (a timeout, not an interval, so that a tick that stops the clock ends it).
function startClock() {
    stopClock();
    tickTimer = setTimeout(() => {
        tickTimer = null;
        tick();
        if (state && state.operationStatus !== 'Standby' && tickTimer === null && isTicking()) {
            startClock();
        }
    }, config.tickMs);
    tickTimer.unref();
}

function isTicking() {
    return ['Playing', 'Scanning', 'TrackChanged', 'Rewind', 'FastForward'].includes(
        state.operationStatus
    );
}

function shuffleOrder() {
    // A fixed permutation (EC 52): every second track going up, then the others. No random numbers,
    // so a test and a screenshot see the same order.
    const numbers = tracks().map((track) => track.number);
    return [...numbers.filter((_, i) => i % 2 === 0), ...numbers.filter((_, i) => i % 2 === 1)];
}

function goToTrack(track, status) {
    state.track = track;
    state.elapsedSec = 0;
    if (state.shuffle === 'ShuffleDisk') {
        state.orderIndex = Math.max(0, state.order.indexOf(track));
    }
    if (status) {
        setStatus(status);
    }
    emit({ type: 'track' });
}

// The track after the current one, in the playing order, wrapping round the disc.
function followingTrack(step = 1) {
    const count = tracks().length;
    if (state.shuffle === 'ShuffleDisk') {
        const index = (state.orderIndex + step + count) % count;
        return state.order[index];
    }
    return ((state.track - 1 + step + count) % count) + 1;
}

function endOfTrack() {
    if (state.repeat === 'RepeatTrack') {
        goToTrack(state.track, 'TrackChanged');
    } else if (state.scanOn || state.operationStatus !== 'Playing') {
        goToTrack(followingTrack(), 'TrackChanged');
    } else {
        const last =
            state.shuffle === 'ShuffleDisk'
                ? state.orderIndex === state.order.length - 1
                : state.track === tracks().length;
        if (last) {
            // The end of the disc: the unit stops on the first track (EC 51).
            stopClock();
            goToTrack(state.shuffle === 'ShuffleDisk' ? state.order[0] : 1, 'Standby');
            return;
        }
        goToTrack(followingTrack(), 'TrackChanged');
    }
    state.operationStatus = state.scanOn ? 'Scanning' : 'Playing';
    emit({ type: 'status' });
}

function tick() {
    const mode = state.operationStatus;
    if (mode === 'Rewind') {
        state.elapsedSec = Math.max(0, state.elapsedSec - config.windSec);
    } else if (mode === 'FastForward') {
        state.elapsedSec += config.windSec;
    } else if (['Playing', 'Scanning', 'TrackChanged'].includes(mode)) {
        state.elapsedSec += config.tickMs / 1000;
    } else {
        return;
    }
    if (state.scanOn && state.elapsedSec >= config.scanSec) {
        endOfTrack();
        return;
    }
    if (state.elapsedSec >= lengthSec()) {
        endOfTrack();
        return;
    }
    emit({ type: 'track' });
}

// ---- the disc ----

function atRest() {
    state.moving = false;
    if (state.target !== state.disc && isFitted()) {
        run();
    }
}

function insertCycle() {
    state.moving = true;
    state.disc = state.target;
    setStatus('LoadingDisc', { operationError: 'ErrorNone', discType: 'Unknown' });
    later(config.loadingMs, () => {
        setStatus('ReadingDisc');
        later(config.readingMs, () => {
            setStatus('Standby');
            later(config.typeAfterStandbyMs, () => {
                state.discType = 'AudioCD';
                state.track = 1;
                state.elapsedSec = 0;
                state.order = shuffleOrder();
                state.orderIndex = 0;
                emit({ type: 'status' });
                emit({ type: 'track' });
                atRest();
            });
        });
    });
}

function ejectCycle() {
    state.moving = true;
    stopClock();
    state.scanOn = false;
    setStatus('EjectingDisc');
    later(config.ejectingMs, () => {
        Object.assign(state, { disc: 'none', discType: 'Unknown', track: 1, elapsedSec: 0 });
        setStatus('DiscEjected');
        if (state.target === 'none') {
            atRest();
        } else {
            later(config.ejectedToLoadingMs, insertCycle);
        }
    });
}

function run() {
    if (state.disc !== 'none') {
        ejectCycle();
    } else {
        insertCycle();
    }
}

// The disc the user wants in the drive ('none' or 'audioCd'). Returns false when the unit is not
// fitted (no firmware path uses a disc without a drive, EC 49) or the kind is not known.
function setDisc(kind) {
    ensure();
    if (!DISCS.includes(kind)) {
        return false;
    }
    if (!isFitted()) {
        logger.info('discdrive', 'No CD unit in the vehicle profile: the disc is refused');
        return false;
    }
    state.target = kind;
    persist();
    emit({ type: 'wish' });
    if (!state.moving && state.target !== state.disc) {
        run();
    }
    return true;
}

// ---- playback (the requests of svcjcicd.so: SourceChange_Req, Play_Req, ...) ----

function play() {
    ensure();
    if (state.disc === 'none' || state.discType === 'Unknown') {
        return false;
    }
    state.scanOn = false;
    setStatus('Playing');
    startClock();
    return true;
}

function pause() {
    ensure();
    if (
        !['Playing', 'Scanning', 'Rewind', 'FastForward', 'TrackChanged'].includes(
            state.operationStatus
        )
    ) {
        return false;
    }
    stopClock();
    state.scanOn = false;
    setStatus('Paused');
    return true;
}

// SourceChange_Req: the CD is the source, and the unit plays once the change is answered.
function selectSource() {
    ensure();
    if (state.selected) {
        return;
    }
    state.selected = true;
    emit({ type: 'source' });
    if (state.disc !== 'none' && state.discType !== 'Unknown') {
        later(config.sourceChangeMs, () => {
            if (state.selected) {
                play();
            }
        });
    }
}

// Another source took the audio focus: the unit pauses by itself (the Pause events with FromApp).
function releaseSource() {
    ensure();
    if (!state.selected) {
        return;
    }
    state.selected = false;
    if (state.operationStatus === 'Playing') {
        pause();
    }
    emit({ type: 'source' });
}

function next() {
    ensure();
    if (state.disc === 'none') {
        return false;
    }
    goToTrack(followingTrack(), state.operationStatus === 'Playing' ? 'TrackChanged' : undefined);
    if (state.operationStatus === 'TrackChanged') {
        state.operationStatus = 'Playing';
        emit({ type: 'status' });
    }
    return true;
}

function previous() {
    ensure();
    if (state.disc === 'none') {
        return false;
    }
    if (state.elapsedSec > config.previousRestartSec) {
        goToTrack(state.track);
    } else {
        goToTrack(followingTrack(-1));
    }
    return true;
}

function wind(status) {
    ensure();
    if (state.disc === 'none' || state.discType === 'Unknown') {
        return false;
    }
    state.scanOn = false;
    setStatus(status);
    startClock();
    return true;
}

function startScan() {
    ensure();
    if (state.disc === 'none' || state.discType === 'Unknown') {
        return false;
    }
    state.scanOn = true;
    setStatus('Scanning');
    startClock();
    return true;
}

function stopScan() {
    ensure();
    if (!state.scanOn) {
        return false;
    }
    state.scanOn = false;
    setStatus('Playing');
    return true;
}

function playTrack(track) {
    ensure();
    if (!Number.isInteger(track) || track < 1 || track > tracks().length) {
        return false;
    }
    goToTrack(track);
    return play();
}

function setRepeat(repeat) {
    ensure();
    if (!REPEATS.includes(repeat)) {
        return false;
    }
    state.repeat = repeat;
    emit({ type: 'setting' });
    return true;
}

function setShuffle(shuffle) {
    ensure();
    if (!SHUFFLES.includes(shuffle)) {
        return false;
    }
    state.shuffle = shuffle;
    state.order = shuffleOrder();
    state.orderIndex = Math.max(0, state.order.indexOf(state.track));
    emit({ type: 'setting' });
    return true;
}

function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

module.exports = {
    config: config,
    getState: getState,
    isFitted: isFitted,
    isReady: isReady,
    isAvailable: isAvailable,
    hasDisc: hasDisc,
    setDisc: setDisc,
    selectSource: selectSource,
    releaseSource: releaseSource,
    play: play,
    pause: pause,
    next: next,
    previous: previous,
    startRewind: () => wind('Rewind'),
    startFastForward: () => wind('FastForward'),
    startScan: startScan,
    stopScan: stopScan,
    playTrack: playTrack,
    setRepeat: setRepeat,
    setShuffle: setShuffle,
    onChange: onChange,
    // Stops everything and forgets the state, which is read from the user settings again (tests).
    reset: () => {
        clearTimeout(timer);
        timer = null;
        stopClock();
        state = null;
        discData = null;
    }
};
