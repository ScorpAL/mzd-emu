const logger = require('../../logger');
const settings = require('./settings');
const vehicleState = require('./vehicleState');
const { loadFixture } = require('../../fixtures');

// Stand-in for the radio service of the car (svcjciradio.so, D-Bus com.jci.radio) and the tuner
// module "TAU" behind it (libjcimod_radio.so). The tuner firmware is not in the CMU image, so what a
// real tuner does in time (how long a seek or a scan step takes, what it does at the ends of the
// band) is not known; the choices below are the emulator's own (emulator choice, EC 16, 17, 23).
//
// What it keeps, as the radio service does: the band, the frequency of each band, the station that
// is received, the operation mode (the strings of the GUI: libjciuiafmradio.so, RADIO_operation_mode_e),
// the scan flag and the AF / REG / TA settings. It tells its listeners what changed:
//   { type: 'status' }                    the tuner status (Tuner_status signal) changed
//   { type: 'scan' }                      the scan flag changed (Scan_status)
//   { type: 'setting', setting: 'AF_SETTING' | 'REG_SETTING' | 'TA_SETTING' }   (Setting_status)
//
// Frequencies: FM in MHz and AM in kHz on the wire (the GUI shows 87.7 and 531); inside this file
// every frequency is a whole number of kHz, so that 87.7 + 0.1 is exactly 87.8.
//
// Persisted like the registry of the radio service (jci/settings/configurations/blm_radio-system.xml:
// FMFreq, Band; AMFreq): the keys fmFreq, amFreq and radioBand of the user settings (EC 1). A saved
// frequency that is not on the grid is moved to the nearest one on it (EC 23).

// Emulator choice (EC 16): the tuner firmware gives no time.
const config = {
    // How long a seek takes, and how long a scan takes to move to the next station.
    seekMs: 700,
    // How long a scan stays on a station it found.
    scanDwellMs: 2000
};

// The tuning grids in kHz, from the GUI's own tables (jci/gui/common/controls/Tuner4/js/Tuner4Ctrl.js,
// _bandData: "eu-fm" line 214, "eu-am" line 234). Only the regions that have an entry are emulated;
// the first pass is the European one (design 17, decision 2). The grid is never kept anywhere else.
const GRIDS = {
    EU: {
        FM: { low: 87500, high: 108000, step: 100 },
        AM: { low: 531, high: 1602, step: 9 }
    }
};

const BANDS = ['FM', 'AM'];
const SEEK_MODES = { up: 'SEEK_UP_MODE', down: 'SEEK_DOWN_MODE' };

const listeners = new Set();
let state = null;
let timer = null;
// The direction of a seek that the user holds (ForcedSeekNextStart ... Stop), or null.
let holdDirection = null;
let stationTable = null;

function regionKey() {
    return vehicleState.current().derived.region.name;
}

// The grid of the band in the region of the car, or undefined when the region is not emulated.
function gridOf(band) {
    return Object.hasOwn(GRIDS, regionKey()) ? GRIDS[regionKey()][band] : undefined;
}

// The radio is ready (the real unit: once the TAU status reaches 2) when the region is one the
// emulator has a grid for. Emulator choice, EC 4: ready at start, no delay.
function isReady() {
    return Object.hasOwn(GRIDS, regionKey());
}

// The fake FM stations of the region, by frequency (server/fixtures/fm-stations.json, all FAKE).
function stations() {
    stationTable = stationTable || loadFixture('fm-stations');
    const list = Object.hasOwn(stationTable, regionKey()) ? stationTable[regionKey()] : [];
    return [...list].sort((a, b) => a.frequency - b.frequency);
}

function toKHz(band, frequency) {
    return band === 'FM' ? Math.round(frequency * 1000) : Math.round(frequency);
}

function fromKHz(band, khz) {
    return band === 'FM' ? khz / 1000 : khz;
}

function isOnGrid(band, khz) {
    const grid = gridOf(band);
    return (
        Boolean(grid) && khz >= grid.low && khz <= grid.high && (khz - grid.low) % grid.step === 0
    );
}

function snap(band, khz) {
    const grid = gridOf(band);
    if (!grid) {
        return khz;
    }
    const clamped = Math.min(Math.max(khz, grid.low), grid.high);
    return grid.low + Math.round((clamped - grid.low) / grid.step) * grid.step;
}

function stationAt(khz) {
    return stations().find((station) => toKHz('FM', station.frequency) === khz);
}

// The state is read from the user settings on first use (the vehicle has to be loaded by then).
function ensure() {
    if (!state) {
        const saved = settings.currentSettings;
        state = {
            band: BANDS.includes(saved.radioBand) ? saved.radioBand : 'FM',
            khz: {
                FM: snap('FM', toKHz('FM', saved.fmFreq)),
                AM: snap('AM', toKHz('AM', saved.amFreq))
            },
            stationName: '',
            picode: 0,
            operationMode: 'NORMAL_MODE',
            scanOn: false,
            // Emulator choice: all three start Off (the defaults of the radio service are not known).
            settings: { AF_SETTING: 'OFF', REG_SETTING: 'OFF', TA_SETTING: 'OFF' }
        };
        receive();
    }
    return state;
}

// The station on the current frequency, if any (only FM has stations).
function receive() {
    const station = state.band === 'FM' ? stationAt(state.khz.FM) : undefined;
    state.stationName = station ? station.stationName : '';
    state.picode = station ? station.piCode : 0;
}

function emit(event) {
    listeners.forEach((listener) => listener(event));
}

function persist() {
    const current = settings.currentSettings;
    const fmFreq = fromKHz('FM', state.khz.FM);
    if (
        current.fmFreq !== fmFreq ||
        current.amFreq !== state.khz.AM ||
        current.radioBand !== state.band
    ) {
        Object.assign(current, { fmFreq, amFreq: state.khz.AM, radioBand: state.band });
        settings.saveUserSettings();
    }
}

// Stops a seek or a scan step in progress; a scan that was on goes off.
function halt() {
    clearTimeout(timer);
    timer = null;
    if (state.scanOn) {
        state.scanOn = false;
        emit({ type: 'scan' });
    }
}

// Every user action that is not a seek hold starts here.
function interrupt() {
    ensure();
    holdDirection = null;
    halt();
}

// Back to the normal mode on the current frequency.
function settle() {
    state.operationMode = 'NORMAL_MODE';
    receive();
    persist();
    emit({ type: 'status' });
}

// The next station above (up) or below (down) the frequency, wrapping round the band; undefined
// when there is none. The wrap is the emulator's choice (EC 17).
function nextStation(direction, khz) {
    const list = stations().map((station) => toKHz('FM', station.frequency));
    const found =
        direction === 'up'
            ? list.find((value) => value > khz)
            : list.findLast((value) => value < khz);
    return found ?? (direction === 'up' ? list[0] : list[list.length - 1]);
}

function getState() {
    ensure();
    return {
        band: state.band,
        freq: fromKHz(state.band, state.khz[state.band]),
        stationName: state.stationName,
        relayName: '',
        nickName: '',
        picode: state.picode,
        operationMode: state.operationMode,
        scanOn: state.scanOn,
        settings: { ...state.settings }
    };
}

// The station that is received now, or undefined (its fake radio text and genre are the metadata).
function currentStation() {
    ensure();
    return state.band === 'FM' ? stationAt(state.khz.FM) : undefined;
}

// Radio_Mode_Req: the band that plays (the radio service Mode_Req(mode, band)).
function setBand(band) {
    ensure();
    if (!BANDS.includes(band)) {
        throw new Error(`Not a band: ${band}`);
    }
    if (band !== state.band) {
        interrupt();
        state.band = band;
        settle();
    }
}

// Tune_Direct_Req: to a frequency of the band (MHz for FM, kHz for AM). Returns false when the
// frequency is not on the grid.
function tuneTo(frequency) {
    ensure();
    const khz = toKHz(state.band, frequency);
    if (!isOnGrid(state.band, khz)) {
        logger.warn('tuner', 'Frequency %s is not on the %s grid', frequency, state.band);
        return false;
    }
    interrupt();
    state.khz[state.band] = khz;
    settle();
    return true;
}

// Tune_Req(direction, steps): up or down by steps of the grid, wrapping at the ends (EC 17).
function step(direction, count) {
    ensure();
    const grid = gridOf(state.band);
    if (!grid || !['up', 'down'].includes(direction) || !Number.isInteger(count) || count < 1) {
        logger.warn('tuner', 'Cannot tune %s by %s steps', direction, count);
        return false;
    }
    interrupt();
    const positions = (grid.high - grid.low) / grid.step + 1;
    const index = (state.khz[state.band] - grid.low) / grid.step;
    const moved =
        (((index + (direction === 'up' ? count : -count)) % positions) + positions) % positions;
    state.khz[state.band] = grid.low + moved * grid.step;
    settle();
    return true;
}

// One seek: the tuner reports the seek mode on the frequency it left, and after config.seekMs the
// next station (Seek_Req). A hold repeats it.
function beginSeek(direction) {
    state.operationMode = SEEK_MODES[direction];
    state.stationName = '';
    state.picode = 0;
    emit({ type: 'status' });
    timer = setTimeout(() => {
        timer = null;
        const found = nextStation(direction, state.khz[state.band]);
        if (found === undefined) {
            logger.info('tuner', 'No station to seek %s', direction);
        } else {
            state.khz.FM = found;
        }
        settle();
        if (holdDirection === direction) {
            beginSeek(direction);
        }
    }, config.seekMs).unref();
}

function seek(direction) {
    interrupt();
    if (state.band === 'FM') {
        beginSeek(direction);
    } else {
        logger.info('tuner', 'No stations on the AM band: seek not emulated');
    }
}

// ForceSeek_Req: seeks again and again until the hold ends.
function holdSeek(direction) {
    interrupt();
    holdDirection = direction;
    beginSeek(direction);
}

function releaseSeek(direction) {
    if (holdDirection === direction) {
        holdDirection = null;
    }
}

// One round of the scan: sweep to the next station (SCAN_UP_MODE), listen to it (SCAN_RECEIVE_MODE),
// then sweep on.
function scanStep() {
    state.operationMode = 'SCAN_UP_MODE';
    state.stationName = '';
    state.picode = 0;
    emit({ type: 'status' });
    timer = setTimeout(() => {
        state.khz.FM = nextStation('up', state.khz.FM);
        state.operationMode = 'SCAN_RECEIVE_MODE';
        receive();
        persist();
        emit({ type: 'status' });
        timer = setTimeout(scanStep, config.scanDwellMs).unref();
    }, config.seekMs).unref();
}

// Scan_Req: scan on when it is off, off when it is on (the firmware's ScanOn / ScanOff by state).
function toggleScan() {
    ensure();
    if (state.scanOn) {
        interrupt();
        settle();
        return;
    }
    interrupt();
    if (state.band !== 'FM' || stations().length === 0) {
        logger.info('tuner', 'No stations to scan');
        return;
    }
    state.scanOn = true;
    emit({ type: 'scan' });
    scanStep();
}

// Setting_Change_Req(type, mode). The decision table lets REG change only while AF is on
// (libjciuiafmradio.so, TurnOnREG / TurnOffREG at Settings). Returns false when it is refused.
function setSetting(type, mode) {
    ensure();
    if (!Object.hasOwn(state.settings, type) || !['ON', 'OFF'].includes(mode)) {
        throw new Error(`Not a setting: ${type} ${mode}`);
    }
    if (type === 'REG_SETTING' && state.settings.AF_SETTING !== 'ON') {
        logger.info('tuner', 'REG changes only while AF is on');
        return false;
    }
    state.settings[type] = mode;
    emit({ type: 'setting', setting: type });
    return true;
}

function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

module.exports = {
    config: config,
    GRIDS: GRIDS,
    isReady: isReady,
    stations: stations,
    getState: getState,
    currentStation: currentStation,
    setBand: setBand,
    tuneTo: tuneTo,
    step: step,
    seek: seek,
    holdSeek: holdSeek,
    releaseSeek: releaseSeek,
    toggleScan: toggleScan,
    setSetting: setSetting,
    onChange: onChange,
    // Stops everything and forgets the state, which is read from the user settings again (tests).
    reset: () => {
        clearTimeout(timer);
        timer = null;
        holdDirection = null;
        state = null;
        stationTable = null;
    }
};
