const logger = require('../../logger');
const settings = require('./settings');
const mediaLibrary = require('./mediaLibrary');

// Stand-in for the USB media chain of the head unit: the two sockets (USB_A, USB_B), the stick in
// each, and the player that plays the stick of the selected socket. In the firmware these are the USB
// manager (svcjciusbmgr.so, usbm), the media service (usbms) and the RACE engine behind it; the
// application libjciuiausbaudio.so is their client (analysis 23b). Each socket always holds the same fake
// stick of fixtures/media-library.json (USB_A the big "STICK A", USB_B the small "STICK B"); the
// emulator controls panel (controlPanel.js) only plugs it in or pulls it out, and that is kept in the
// user settings (`usbSockets`, EC 64). The emulator has no
// sound.
//
// Nothing of the playback is in the logs captured from a real car, so the player is an emulator choice (EC 62 to 70):
// the playing order is the order of the files in the fixture, the source starts to play when it is
// selected and resumes where it was, the track clock ticks once a second, a track ends into the next
// one, the end of the list stops on the first track, Previous restarts a track that has played more
// than 3 s. The emulator has no sound.
//
// It tells its listeners what changed:
//   { type: 'plug', socket, previous, device, lost }
//                                 a stick was plugged in or pulled out (a replaced stick is one event);
//                                 previous and device are deviceOf() before and after, lost is true when
//                                 the socket was the selected one
//   { type: 'source' }            a socket became or stopped being the selected one
//   { type: 'browsing', what }    the lists became usable on the selected stick ('folder', 'metadata')
//   { type: 'queue' }             the playing list changed (a song of a list was played, before 'track')
//   { type: 'track' }             another track plays (or the same one again)
//   { type: 'time' }              the elapsed time changed
//   { type: 'state' }             playing or paused
//   { type: 'setting' }           repeat or shuffle changed
//   { type: 'end' }               the playing list ended and the player stopped

// Emulator choices (EC 62 to 70).
const config = {
    tickMs: 1000,
    previousRestartSec: 3,
    // After a stick is selected the lists become usable one after the other (EC 66).
    folderBrowsingMs: 300,
    metadataBrowsingMs: 700
};

const SOCKETS = ['A', 'B'];
// The filter of the default playing list (usbBrowse.FILTER.ALL_SONGS) and "no id".
const ALL_SONGS = 6;
const OBJECT_ID_INVALID = 2147483647;
const REPEATS = ['NONE', 'ALL', 'ONE'];
const SHUFFLES = ['NONE', 'TRACKS'];
const DEVICE_IDS = { A: 1, B: 2 };
// The stick of each socket (volumes of the fixture, EC 64).
const STICK_OF_SOCKET = { A: 'usbStickA', B: 'usbStickB' };

const listeners = new Set();
let state = null;
let tickTimer = null;
let browsingTimer = null;

function emit(event) {
    listeners.forEach((listener) => listener(event));
}

function newSocket(volume) {
    // `queue` is the list that the player was last started from (see playFrom), null for the default one.
    return { volume, index: 0, elapsedSec: 0, repeat: 'NONE', shuffle: 'NONE', queue: null };
}

function ensure() {
    if (!state) {
        const saved = settings.currentSettings.usbSockets || {};
        state = {
            sockets: Object.fromEntries(
                // Any truthy saved value plugs the stick in: an older file named the stick itself.
                SOCKETS.map((socket) => [
                    socket,
                    newSocket(saved[socket] ? STICK_OF_SOCKET[socket] : null)
                ])
            ),
            selected: null,
            playing: false,
            // The list ran to its end: the screen shows no track until the player plays again.
            ended: false
        };
    }
    return state;
}

function check(socket) {
    if (!SOCKETS.includes(socket)) {
        throw new Error(`Not a USB socket: ${socket}`);
    }
    return socket;
}

function isPlugged(socket) {
    return ensure().sockets[check(socket)].volume !== null;
}

// The device that a socket holds, as TimedSbn_ConnectionStatus describes it, or null.
function deviceOf(socket) {
    const { volume } = ensure().sockets[check(socket)];
    if (volume === null) {
        return null;
    }
    const { deviceName, deviceType } = mediaLibrary.getVolume(volume);
    return { deviceId: DEVICE_IDS[socket], name: deviceName, type: deviceType };
}

// The playing list of a socket: the list that a song was played from (playFrom), else the playable files
// of its stick in the order of the fixture (EC 62).
function playlist(socket) {
    const { volume, queue } = ensure().sockets[check(socket)];
    if (volume === null) {
        return [];
    }
    return queue ? queue.files : mediaLibrary.playlistOf(volume);
}

// What the playing list is, as NowPlayingData names it: { filter, path, playListName }. The default list
// is all the songs of the stick (USBMS_BROWSE_ALL_SONGS, no ids; EC 62), and no list is its path 'AllSongs'.
function queueInfo(socket) {
    const { queue } = ensure().sockets[check(socket)];
    return queue
        ? { filter: queue.filter, path: queue.path, playListName: queue.playListName }
        : {
              filter: {
                  filterEnum: ALL_SONGS,
                  idLevel1: OBJECT_ID_INVALID,
                  idLevel2: OBJECT_ID_INVALID,
                  idLevel3: OBJECT_ID_INVALID
              },
              path: 'AllSongs',
              playListName: ''
          };
}

// The order that the shuffle plays the list in (EC 69): every second track going up, then the
// others. No random numbers, so a test and a screenshot see the same order.
function shuffleOrder(count) {
    const numbers = Array.from({ length: count }, (_, i) => i);
    return [...numbers.filter((i) => i % 2 === 0), ...numbers.filter((i) => i % 2 === 1)];
}

function current() {
    ensure();
    return state.selected === null ? null : state.sockets[state.selected];
}

function durationOf(socket) {
    const file = playlist(socket)[state.sockets[socket].index];
    return file ? file.durationSec : 0;
}

// ---- the clock of the track ----

function stopClock() {
    clearTimeout(tickTimer);
    tickTimer = null;
}

function startClock() {
    stopClock();
    tickTimer = setTimeout(() => {
        tickTimer = null;
        tick();
        if (state && state.playing && tickTimer === null) {
            startClock();
        }
    }, config.tickMs);
    tickTimer.unref();
}

function tick() {
    const socket = state.selected;
    state.sockets[socket].elapsedSec += 1;
    if (state.sockets[socket].elapsedSec >= durationOf(socket)) {
        trackEnded(socket);
    } else {
        emit({ type: 'time' });
    }
}

// The index of the track after the one playing, or -1 at the end of the list (wrap: the first).
function neighbour(socket, step, wrap) {
    const entry = state.sockets[socket];
    const count = playlist(socket).length;
    const order = entry.shuffle === 'TRACKS' ? shuffleOrder(count) : [...Array(count).keys()];
    const position = order.indexOf(entry.index) + step;
    if (position >= 0 && position < count) {
        return order[position];
    }
    return wrap ? order[(position + count) % count] : -1;
}

function goTo(socket, index) {
    const entry = state.sockets[socket];
    entry.index = index;
    entry.elapsedSec = 0;
    state.ended = false;
    emit({ type: 'track' });
}

// The track played to its end: the same one again (repeat one), the next one, the first one again
// (repeat all), or the end of the list (EC 67).
function trackEnded(socket) {
    const entry = state.sockets[socket];
    if (entry.repeat === 'ONE') {
        goTo(socket, entry.index);
        return;
    }
    const next = neighbour(socket, 1, entry.repeat === 'ALL');
    if (next >= 0) {
        goTo(socket, next);
        return;
    }
    stopClock();
    state.playing = false;
    state.ended = true;
    entry.index = 0;
    entry.elapsedSec = 0;
    emit({ type: 'end' });
}

function clearBrowsing() {
    clearTimeout(browsingTimer);
    browsingTimer = null;
}

function setPlaying(playing) {
    if (state.playing === playing) {
        return;
    }
    state.playing = playing;
    if (playing) {
        startClock();
    } else {
        stopClock();
    }
    emit({ type: 'state' });
}

// ---- the sticks in the sockets ----

function persist() {
    const saved = settings.currentSettings.usbSockets || {};
    if (SOCKETS.some((socket) => saved[socket] !== (state.sockets[socket].volume !== null))) {
        settings.currentSettings.usbSockets = Object.fromEntries(
            SOCKETS.map((socket) => [socket, state.sockets[socket].volume !== null])
        );
        settings.saveUserSettings();
    }
}

// Empties the socket. Returns true when it was the selected one (the source is lost).
function removeStick(socket) {
    const lost = state.selected === socket;
    if (lost) {
        stopClock();
        clearBrowsing();
        state.playing = false;
        state.ended = false;
        state.selected = null;
    }
    state.sockets[socket] = newSocket(null);
    return lost;
}

// Plugs the stick of the socket in or pulls it out. Nothing happens when it is already so.
function setPlugged(socket, plugged) {
    ensure();
    check(socket);
    const want = Boolean(plugged);
    if (want === (state.sockets[socket].volume !== null)) {
        return;
    }
    const previous = deviceOf(socket);
    const lost = removeStick(socket);
    state.sockets[socket] = newSocket(want ? STICK_OF_SOCKET[socket] : null);
    persist();
    emit({ type: 'plug', socket, previous, device: deviceOf(socket), lost });
}

// ---- the source ----

function isSelected(socket) {
    ensure();
    return state.selected === socket;
}

// The socket becomes the source: the player plays the stick (the first track, or where it stopped
// when the source was left, EC 65) and the lists become usable one after the other (EC 66).
function selectSource(socket) {
    ensure();
    check(socket);
    if (!isPlugged(socket)) {
        return false;
    }
    if (state.selected !== null && state.selected !== socket) {
        releaseSource();
    }
    state.selected = socket;
    state.ended = false;
    clearBrowsing();
    browsingTimer = setTimeout(() => {
        emit({ type: 'browsing', what: 'folder' });
        browsingTimer = setTimeout(() => {
            browsingTimer = null;
            emit({ type: 'browsing', what: 'metadata' });
        }, config.metadataBrowsingMs);
        browsingTimer.unref();
    }, config.folderBrowsingMs);
    browsingTimer.unref();
    emit({ type: 'source' });
    if (playlist(socket).length > 0) {
        setPlaying(true);
    }
    return true;
}

// A song of a list was chosen: the playable files of that list become the playing list, and the chosen
// one plays from its start (EC 75). `list` is { filter, path, playListName, files }, `index` the place of
// the song in `files`. Does nothing unless the socket is the source.
function playFrom(list, index) {
    const entry = current();
    if (entry === null || !(index >= 0 && index < list.files.length)) {
        return false;
    }
    entry.queue = {
        filter: list.filter,
        path: list.path,
        playListName: list.playListName || '',
        files: list.files
    };
    entry.index = index;
    entry.elapsedSec = 0;
    state.ended = false;
    emit({ type: 'queue' });
    emit({ type: 'track' });
    setPlaying(true);
    return true;
}

// Another source took over, or the stick went: the player pauses and keeps its place.
function releaseSource() {
    ensure();
    if (state.selected === null) {
        return;
    }
    clearBrowsing();
    stopClock();
    state.playing = false;
    state.selected = null;
    emit({ type: 'source' });
}

// ---- the player buttons ----

function play() {
    if (current() === null || playlist(state.selected).length === 0) {
        return;
    }
    if (state.ended) {
        state.ended = false;
        emit({ type: 'track' });
    }
    setPlaying(true);
}

function pause() {
    if (current() !== null) {
        setPlaying(false);
    }
}

function next() {
    if (current() !== null && playlist(state.selected).length > 0) {
        goTo(state.selected, neighbour(state.selected, 1, true));
    }
}

function previous() {
    const entry = current();
    if (entry === null || playlist(state.selected).length === 0) {
        return;
    }
    if (entry.elapsedSec > config.previousRestartSec) {
        goTo(state.selected, entry.index);
    } else {
        goTo(state.selected, neighbour(state.selected, -1, true));
    }
}

// The scrubber: a percent (0 to 100) of the track.
function jump(percent) {
    const entry = current();
    if (entry === null || !Number.isFinite(percent) || playlist(state.selected).length === 0) {
        return;
    }
    const clamped = Math.min(100, Math.max(0, percent));
    entry.elapsedSec = Math.min(
        Math.max(durationOf(state.selected) - 1, 0),
        Math.floor((durationOf(state.selected) * clamped) / 100)
    );
    emit({ type: 'time' });
}

// The repeat button: none, all, one, none (EC 68).
function cycleRepeat() {
    const entry = current();
    if (entry !== null) {
        entry.repeat = REPEATS[(REPEATS.indexOf(entry.repeat) + 1) % REPEATS.length];
        emit({ type: 'setting' });
    }
}

function toggleShuffle() {
    const entry = current();
    if (entry !== null) {
        entry.shuffle = SHUFFLES[(SHUFFLES.indexOf(entry.shuffle) + 1) % SHUFFLES.length];
        emit({ type: 'setting' });
    }
}

// What the selected stick plays now, or null: the tags of the file and its place in the list.
function metadata() {
    const entry = current();
    const file = entry === null ? undefined : playlist(state.selected)[entry.index];
    if (!file || state.ended) {
        return null;
    }
    return {
        index: entry.index,
        count: playlist(state.selected).length,
        title: file.tags.title,
        artist: file.tags.artist,
        album: file.tags.album,
        genre: file.tags.genre,
        art: file.art,
        durationSec: file.durationSec
    };
}

function getState() {
    ensure();
    const sockets = Object.fromEntries(
        SOCKETS.map((socket) => {
            const device = deviceOf(socket);
            return [
                socket,
                {
                    volume: state.sockets[socket].volume,
                    plugged: device !== null,
                    deviceName: device ? device.name : '',
                    deviceType: device ? device.type : ''
                }
            ];
        })
    );
    const entry = current();
    return {
        sockets,
        selected: state.selected,
        playing: state.playing,
        ended: state.ended,
        elapsedSec: entry ? entry.elapsedSec : 0,
        repeat: entry ? entry.repeat : 'NONE',
        shuffle: entry ? entry.shuffle : 'NONE'
    };
}

function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

module.exports = {
    SOCKETS,
    config,
    isPlugged,
    isSelected,
    deviceOf,
    playlist,
    queueInfo,
    playFrom,
    setPlugged,
    selectSource,
    releaseSource,
    play,
    pause,
    next,
    previous,
    jump,
    cycleRepeat,
    toggleShuffle,
    metadata,
    getState,
    onChange,
    // Stops everything and forgets the state, which is read from the user settings again (tests).
    reset: () => {
        stopClock();
        clearBrowsing();
        state = null;
        logger.debug('usb', 'reset');
    }
};
