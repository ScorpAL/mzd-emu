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
// the scan flag. The AF / REG / TA settings are user settings kept in settings.js. It tells its listeners what changed:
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
    scanDwellMs: 2000,
    // How long the AM Auto Memory update takes (EC 45).
    autoMemoryMs: 3000
};

// The tuning grids in kHz, from the GUI's own tables (jci/gui/common/controls/Tuner4/js/Tuner4Ctrl.js,
// _bandData). A band is a list of segments, named like the dial bands of the GUI: the European AM
// dial has two, long wave "eu-am(lw)" 153 to 279 kHz and medium wave "eu-am" 531 to 1602 kHz (the
// AM application, _amRadiostepCountData.REGION_EU: low 153, high 279, low2 531, high2 1602, stepInc 9).
// Only the regions that have an entry are emulated; the first pass is the European one (design 17,
// decision 2). The grid is never kept anywhere else.
const GRIDS = {
    EU: {
        FM: [{ name: 'eu-fm', low: 87500, high: 108000, step: 100 }],
        AM: [
            { name: 'eu-am(lw)', low: 153, high: 279, step: 9 },
            { name: 'eu-am', low: 531, high: 1602, step: 9 }
        ]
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
let amTable = null;

function regionKey() {
    return vehicleState.current().derived.region.name;
}

// The segments of the band in the region of the car, or undefined when the region is not emulated.
function gridOf(band) {
    return Object.hasOwn(GRIDS, regionKey()) ? GRIDS[regionKey()][band] : undefined;
}

// A band is walked as one row of positions, segment after segment: up from the end of one segment
// goes to the start of the next one, and from the last one back to the first (EC 17, 44).
function positionCount(segments) {
    return segments.reduce((sum, seg) => sum + (seg.high - seg.low) / seg.step + 1, 0);
}

function positionOf(segments, khz) {
    let offset = 0;
    for (const seg of segments) {
        if (khz >= seg.low && khz <= seg.high && (khz - seg.low) % seg.step === 0) {
            return offset + (khz - seg.low) / seg.step;
        }
        offset += (seg.high - seg.low) / seg.step + 1;
    }
    return -1;
}

function frequencyAt(segments, position) {
    let rest = position;
    for (const seg of segments) {
        const count = (seg.high - seg.low) / seg.step + 1;
        if (rest < count) {
            return seg.low + rest * seg.step;
        }
        rest -= count;
    }
    return undefined;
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
    return Boolean(grid) && positionOf(grid, khz) >= 0;
}

// The nearest frequency of the grid (the lower one when two are equally near).
function snap(band, khz) {
    const grid = gridOf(band);
    if (!grid) {
        return khz;
    }
    let best;
    for (const seg of grid) {
        const clamped = Math.min(Math.max(khz, seg.low), seg.high);
        const candidate = seg.low + Math.round((clamped - seg.low) / seg.step) * seg.step;
        if (best === undefined || Math.abs(candidate - khz) < Math.abs(best - khz)) {
            best = candidate;
        }
    }
    return best;
}

// The fake AM stations of the region in kHz, ascending (server/fixtures/am-stations.json, all FAKE).
// The European AM band has no RDS, so they have no name and no PI code.
function amFrequencies() {
    amTable = amTable || loadFixture('am-stations');
    const list = Object.hasOwn(amTable, regionKey()) ? amTable[regionKey()] : [];
    return list.map((station) => station.frequency).sort((a, b) => a - b);
}

// The frequencies of the stations of the band, ascending, in kHz.
function frequencies(band) {
    return band === 'FM'
        ? stations().map((station) => toKHz('FM', station.frequency))
        : amFrequencies();
}

function stationAt(khz) {
    return stations().find((station) => toKHz('FM', station.frequency) === khz);
}

// The AF, REG and TA settings of the radio service are user settings (radioAf, radioReg, radioTa; the
// start value Off is the emulator's choice, EC 16, EC 92). They are read where they are used and not
// copied, so a reset of the settings reaches the tuner at once.
const SETTING_KEYS = { AF_SETTING: 'radioAf', REG_SETTING: 'radioReg', TA_SETTING: 'radioTa' };

function radioSettings() {
    return Object.fromEntries(
        Object.entries(SETTING_KEYS).map(([type, key]) => [
            type,
            settings.currentSettings[key] === 'On' ? 'ON' : 'OFF'
        ])
    );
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
            autoMemory: { status: 'NONE', list: [] }
        };
        const savedList = Array.isArray(saved.amAutoMemory) ? saved.amAutoMemory : [];
        const list = savedList.filter((khz) => Number.isInteger(khz) && isOnGrid('AM', khz));
        state.autoMemory = { status: list.length > 0 ? 'AVAILABLE' : 'NONE', list };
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

// Saves what changed. A saved frequency off the grid is read as the nearest one on it (EC 23), so the
// state is compared with that reading: the start frequency of the AM band (530, not on the European grid)
// is not written just because the state holds its grid neighbour.
function persist() {
    const current = settings.currentSettings;
    const changes = {};
    if (state.khz.FM !== snap('FM', toKHz('FM', current.fmFreq))) {
        changes.fmFreq = fromKHz('FM', state.khz.FM);
    }
    if (state.khz.AM !== snap('AM', toKHz('AM', current.amFreq))) {
        changes.amFreq = state.khz.AM;
    }
    if (current.radioBand !== state.band) {
        changes.radioBand = state.band;
    }
    if (JSON.stringify(current.amAutoMemory) !== JSON.stringify(state.autoMemory.list)) {
        changes.amAutoMemory = [...state.autoMemory.list];
    }
    if (Object.keys(changes).length > 0) {
        Object.assign(current, changes);
        settings.saveUserSettings();
    }
}

// Stops a seek or a scan step in progress; a scan that was on goes off.
function halt() {
    clearTimeout(timer);
    timer = null;
    if (state.autoMemory.status === 'UPDATING') {
        // An update that is cut short leaves the list as it was (EC 45).
        state.autoMemory.status = state.autoMemory.list.length > 0 ? 'AVAILABLE' : 'NONE';
        emit({ type: 'autoMemory' });
    }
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

// The next station above (up) or below (down) the frequency, wrapping round the band (the AM band
// from the top of the medium wave to the start of the long wave); undefined when there is none.
// The wrap is the emulator's choice (EC 17).
function nextStation(direction, khz) {
    const list = frequencies(state.band);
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
        autoMemory: { status: state.autoMemory.status, list: [...state.autoMemory.list] },
        settings: radioSettings()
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

// What leaving the NowPlaying screen does (StopScanAndSeek, the exit function of its column in the
// decision table of libjciuiaamradio.so): a scan or a seek in progress ends on the frequency it is at.
function stopScanAndSeek() {
    ensure();
    if (state.scanOn || state.operationMode !== 'NORMAL_MODE') {
        interrupt();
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
    const positions = positionCount(grid);
    const index = positionOf(grid, state.khz[state.band]);
    const moved =
        (((index + (direction === 'up' ? count : -count)) % positions) + positions) % positions;
    state.khz[state.band] = frequencyAt(grid, moved);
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
            state.khz[state.band] = found;
        }
        settle();
        if (holdDirection === direction) {
            beginSeek(direction);
        }
    }, config.seekMs).unref();
}

function seek(direction) {
    interrupt();
    beginSeek(direction);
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
        state.khz[state.band] = nextStation('up', state.khz[state.band]);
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
    if (frequencies(state.band).length === 0) {
        logger.info('tuner', 'No stations to scan');
        return;
    }
    state.scanOn = true;
    emit({ type: 'scan' });
    scanStep();
}

// The AM Auto Memory update (UpdateStationList, "Auto_M_Req ... Saving Freq" in libjciuiaamradio.so):
// the tuner goes through the band in AUTO_M_MODE, stores the stations it finds and returns to the
// frequency it saved. Only the AM band is emulated; what is found is every fake AM station and the
// time it takes is the emulator's (EC 45). Returns false when the AM band is not the one that plays.
function updateAutoMemory() {
    ensure();
    if (state.band !== 'AM') {
        logger.warn('tuner', 'Auto Memory is updated on the AM band only');
        return false;
    }
    interrupt();
    const saved = state.khz.AM;
    state.autoMemory.status = 'UPDATING';
    state.operationMode = 'AUTO_M_MODE';
    state.stationName = '';
    state.picode = 0;
    emit({ type: 'autoMemory' });
    emit({ type: 'status' });
    timer = setTimeout(() => {
        timer = null;
        state.autoMemory = { status: 'AVAILABLE', list: amFrequencies() };
        state.khz.AM = saved;
        settle();
        emit({ type: 'autoMemory' });
    }, config.autoMemoryMs).unref();
    return true;
}

// Setting_Change_Req(type, mode). The decision table lets REG change only while AF is on
// (libjciuiafmradio.so, TurnOnREG / TurnOffREG at Settings). Returns false when it is refused.
function setSetting(type, mode) {
    ensure();
    if (!Object.hasOwn(SETTING_KEYS, type) || !['ON', 'OFF'].includes(mode)) {
        throw new Error(`Not a setting: ${type} ${mode}`);
    }
    if (type === 'REG_SETTING' && radioSettings().AF_SETTING !== 'ON') {
        logger.info('tuner', 'REG changes only while AF is on');
        return false;
    }
    settings.currentSettings[SETTING_KEYS[type]] = mode === 'ON' ? 'On' : 'Off';
    settings.saveUserSettings();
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
    frequencies: frequencies,
    getState: getState,
    currentStation: currentStation,
    setBand: setBand,
    stopScanAndSeek: stopScanAndSeek,
    tuneTo: tuneTo,
    step: step,
    seek: seek,
    holdSeek: holdSeek,
    releaseSeek: releaseSeek,
    toggleScan: toggleScan,
    updateAutoMemory: updateAutoMemory,
    setSetting: setSetting,
    onChange: onChange,
    // Stops everything and forgets the state, which is read from the user settings again (tests).
    reset: () => {
        clearTimeout(timer);
        timer = null;
        holdDirection = null;
        state = null;
        stationTable = null;
        amTable = null;
    }
};
