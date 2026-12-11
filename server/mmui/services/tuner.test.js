const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const tuner = require('./tuner');
const settings = require('./settings');
const vehicleState = require('./vehicleState');
const { loadFixture } = require('../../fixtures');
const { captureLogs } = require('../../testing/logs');
const { useCleanState } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');

// The EU grid, written out here on purpose: the fixture is checked against this copy, and
// guiContract.jci.test.js checks the copy in tuner.js against the GUI (Tuner4Ctrl.js, "eu-fm" line 214).
const EU_FM = { name: 'eu-fm', low: 87500, high: 108000, step: 100 };
const EU_AM_LW = { name: 'eu-am(lw)', low: 153, high: 279, step: 9 };
const EU_AM = { name: 'eu-am', low: 531, high: 1602, step: 9 };

// The names of the genres of the GUI's genre list (fmradioApp.js, _ptyRDSText.dbapiGenre, line 175).
const RDS_GENRES = [
    'News',
    'Affairs',
    'Info',
    'Sport',
    'Educate',
    'Drama',
    'Culture',
    'Science',
    'Varied',
    'Pop M',
    'Rock M',
    'Easy M',
    'Light M',
    'Classics',
    'Other M',
    'Weather',
    'Finance',
    'Children',
    'Social',
    'Religion',
    'Phone In',
    'Travel',
    'Leisure',
    'Jazz',
    'Country',
    'Nation M',
    'Oldies',
    'Folk M',
    'Document'
];

// The tuner starts from the registry defaults, whatever user-settings.json (MZD_USER_SETTINGS) holds.
function startFromDefaults() {
    const { fmFreq, amFreq, radioBand, amAutoMemory } = settings.DEFAULT_SETTINGS;
    Object.assign(settings.currentSettings, { fmFreq, amFreq, radioBand, amAutoMemory });
    tuner.reset();
}

// Collects what the tuner tells its listeners.
function listen(t) {
    const events = [];
    t.after(tuner.onChange((event) => events.push({ ...event, ...snapshot() })));
    return events;
}

function snapshot() {
    const { freq, operationMode, scanOn, stationName } = tuner.getState();
    return { freq, operationMode, scanOn, stationName };
}

describe('tuner', () => {
    const fixture = useCleanState();
    beforeEach(startFromDefaults);

    describe('the fake stations (fixtures/fm-stations.json)', () => {
        const stations = loadFixture('fm-stations').EU;

        it('are marked fake, by name, and need a second page of the GUI list (20 at a time)', () => {
            assert.equal(loadFixture('fm-stations')._fake, true);
            assert.ok(stations.length > 20);
            for (const station of stations) {
                assert.match(station.stationName, /^FAKE /);
                assert.match(station.radioText, /FAKE/);
            }
        });

        it('lie on the EU grid, once each, with different PI codes and genres of the GUI list', () => {
            const kHz = stations.map((station) => Math.round(station.frequency * 1000));
            for (const value of kHz) {
                assert.ok(value >= EU_FM.low && value <= EU_FM.high, `${value} is in the band`);
                assert.equal((value - EU_FM.low) % EU_FM.step, 0, `${value} is on the grid`);
            }
            assert.equal(new Set(kHz).size, stations.length);
            assert.equal(new Set(stations.map((s) => s.piCode)).size, stations.length);
            for (const station of stations) {
                assert.ok(RDS_GENRES.includes(station.genre), station.genre);
            }
        });

        it('are the tuner grid of the service', () => {
            assert.deepEqual(tuner.GRIDS.EU.FM, [EU_FM]);
            assert.deepEqual(tuner.GRIDS.EU.AM, [EU_AM_LW, EU_AM]);
        });
    });

    describe('the start', () => {
        it('is the registry default, FM 87.7 MHz, with the station that sits there (none)', () => {
            assert.deepEqual(tuner.getState(), {
                band: 'FM',
                freq: 87.7,
                stationName: '',
                relayName: '',
                nickName: '',
                picode: 0,
                operationMode: 'NORMAL_MODE',
                scanOn: false,
                autoMemory: { status: 'NONE', list: [] },
                settings: { AF_SETTING: 'OFF', REG_SETTING: 'OFF', TA_SETTING: 'OFF' }
            });
        });

        it('is ready with the test car (a region it has a grid for) and not for another region', (t) => {
            assert.equal(tuner.isReady(), true);
            t.mock.method(vehicleState, 'current', () => ({
                derived: { region: { name: 'NA', value: 2 } }
            }));
            assert.equal(tuner.isReady(), false);
        });

        it('reads the saved frequency and band, and moves a frequency off the grid to the nearest one', () => {
            Object.assign(settings.currentSettings, {
                fmFreq: 96.14,
                amFreq: 530,
                radioBand: 'AM'
            });
            tuner.reset();
            const state = tuner.getState();
            assert.equal(state.band, 'AM');
            assert.equal(state.freq, 531);
            tuner.setBand('FM');
            assert.equal(tuner.getState().freq, 96.1);
        });

        it('reads a band it does not know as FM', () => {
            settings.currentSettings.radioBand = 'HAR';
            tuner.reset();
            assert.equal(tuner.getState().band, 'FM');
        });
    });

    describe('tuneTo', () => {
        it('tunes to a station: its name and PI code, one status, and saves the frequency', (t) => {
            const events = listen(t);
            assert.equal(tuner.tuneTo(96.1), true);
            const state = tuner.getState();
            assert.equal(state.stationName, 'FAKE FM 11');
            assert.equal(state.picode, 4107);
            assert.equal(state.operationMode, 'NORMAL_MODE');
            assert.deepEqual(
                events.map((e) => e.type),
                ['status']
            );
            assert.equal(settings.currentSettings.fmFreq, 96.1);
            assert.equal(fixture.saves, 1);
        });

        it('a frequency with no station has an empty station name', () => {
            tuner.tuneTo(96.1);
            tuner.tuneTo(96.2);
            assert.equal(tuner.getState().stationName, '');
            assert.equal(tuner.getState().picode, 0);
        });

        it('refuses a frequency that is not on the grid and changes nothing', (t) => {
            const logs = captureLogs(t, 'warn');
            const events = listen(t);
            for (const bad of [96.15, 87.4, 108.1, 0]) {
                assert.equal(tuner.tuneTo(bad), false, String(bad));
            }
            assert.equal(tuner.getState().freq, 87.7);
            assert.deepEqual(events, []);
            assert.equal(logs.count({ level: 'warn', scope: 'tuner' }), 4);
        });

        it('saves a frequency once, not again while it stays', () => {
            tuner.tuneTo(96.1);
            tuner.tuneTo(96.1);
            assert.equal(fixture.saves, 1);
        });
    });

    describe('step', () => {
        it('moves by the steps of the grid, up and down', () => {
            tuner.step('up', 3);
            assert.equal(tuner.getState().freq, 88.0);
            tuner.step('down', 5);
            assert.equal(tuner.getState().freq, 87.5);
        });

        it('wraps round at the ends of the band (EC 17)', () => {
            tuner.tuneTo(87.5);
            tuner.step('down', 1);
            assert.equal(tuner.getState().freq, 108);
            tuner.step('up', 1);
            assert.equal(tuner.getState().freq, 87.5);
            tuner.step('up', 207);
            assert.equal(tuner.getState().freq, 87.6);
        });

        it('refuses a bad direction or count', (t) => {
            captureLogs(t, 'error');
            for (const [direction, count] of [
                ['left', 1],
                ['up', 0],
                ['up', 1.5],
                ['up', undefined],
                ['up', '2']
            ]) {
                assert.equal(tuner.step(direction, count), false, `${direction} ${count}`);
            }
            assert.equal(tuner.getState().freq, 87.7);
        });
    });

    describe('seek', () => {
        beforeEach((t) => {
            useMockTimers(t);
            tuner.tuneTo(96.1);
        });

        it('reports the seek mode on the old frequency, then the next station above', (t) => {
            const events = listen(t);
            tuner.seek('up');
            assert.deepEqual(
                events.map((e) => [e.type, e.operationMode, e.freq, e.stationName]),
                [['status', 'SEEK_UP_MODE', 96.1, '']]
            );
            t.mock.timers.tick(tuner.config.seekMs - 1);
            assert.equal(events.length, 1);
            t.mock.timers.tick(1);
            assert.deepEqual(events.at(-1), {
                type: 'status',
                operationMode: 'NORMAL_MODE',
                freq: 96.9,
                stationName: 'FAKE FM 12',
                scanOn: false
            });
            assert.equal(events.length, 2);
            assert.equal(settings.currentSettings.fmFreq, 96.9);
        });

        it('down finds the station below, and wraps round the band at either end', (t) => {
            tuner.seek('down');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 95.3);
            tuner.tuneTo(88.1);
            tuner.seek('down');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 106.5);
            tuner.seek('up');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 88.1);
        });

        it('a second seek replaces the first', (t) => {
            const events = listen(t);
            tuner.seek('up');
            t.mock.timers.tick(100);
            tuner.seek('down');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 95.3);
            assert.deepEqual(
                events.map((e) => e.operationMode),
                ['SEEK_UP_MODE', 'SEEK_DOWN_MODE', 'NORMAL_MODE']
            );
        });

        it('a tune stops the seek', (t) => {
            tuner.seek('up');
            tuner.step('up', 1);
            t.mock.timers.tick(10 * tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 96.2);
        });

        it('a hold seeks again and again until it is released, then the seek in progress ends', (t) => {
            tuner.holdSeek('up');
            t.mock.timers.tick(tuner.config.seekMs);
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 97.7);
            assert.equal(tuner.getState().operationMode, 'SEEK_UP_MODE');
            tuner.releaseSeek('up');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 98.5);
            assert.equal(tuner.getState().operationMode, 'NORMAL_MODE');
            t.mock.timers.tick(10 * tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 98.5);
        });

        it('releasing the other direction does not end a hold', (t) => {
            tuner.holdSeek('up');
            tuner.releaseSeek('down');
            t.mock.timers.tick(2 * tuner.config.seekMs);
            assert.equal(tuner.getState().operationMode, 'SEEK_UP_MODE');
        });

        it('with no station at all it stays where it is', (t) => {
            const logs = captureLogs(t, 'info');
            t.mock.method(vehicleState, 'current', () => ({
                derived: { region: { name: 'NA', value: 2 } }
            }));
            tuner.seek('up');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 96.1);
            assert.ok(logs.find({ scope: 'tuner', message: 'No station to seek up' }));
        });

        it('leaves no timer behind when the tuner is reset', (t) => {
            tuner.seek('up');
            tuner.reset();
            const events = listen(t);
            t.mock.timers.tick(10 * tuner.config.seekMs);
            assert.deepEqual(events, []);
        });
    });

    describe('scan', () => {
        beforeEach((t) => {
            useMockTimers(t);
            tuner.tuneTo(96.1);
        });

        it('sweeps to a station, listens to it for the dwell time, sweeps on, until it is toggled off', (t) => {
            const events = listen(t);
            tuner.toggleScan();
            t.mock.timers.tick(tuner.config.seekMs);
            t.mock.timers.tick(tuner.config.scanDwellMs);
            t.mock.timers.tick(tuner.config.seekMs);
            tuner.toggleScan();
            assert.deepEqual(
                events.map((e) => [e.type, e.operationMode, e.freq, e.scanOn]),
                [
                    ['scan', 'NORMAL_MODE', 96.1, true],
                    ['status', 'SCAN_UP_MODE', 96.1, true],
                    ['status', 'SCAN_RECEIVE_MODE', 96.9, true],
                    ['status', 'SCAN_UP_MODE', 96.9, true],
                    ['status', 'SCAN_RECEIVE_MODE', 97.7, true],
                    ['scan', 'SCAN_RECEIVE_MODE', 97.7, false],
                    ['status', 'NORMAL_MODE', 97.7, false]
                ]
            );
            assert.equal(tuner.getState().stationName, 'FAKE FM 13');
            t.mock.timers.tick(10 * tuner.config.scanDwellMs);
            assert.equal(events.length, 7);
        });

        it('stopped while sweeping, it stays on the station it left', (t) => {
            tuner.toggleScan();
            t.mock.timers.tick(tuner.config.seekMs + 10);
            t.mock.timers.tick(tuner.config.scanDwellMs);
            assert.equal(tuner.getState().operationMode, 'SCAN_UP_MODE');
            tuner.toggleScan();
            assert.equal(tuner.getState().freq, 96.9);
            assert.equal(tuner.getState().stationName, 'FAKE FM 12');
            assert.equal(tuner.getState().scanOn, false);
        });

        it('a tune, a seek or a station of the list ends it', (t) => {
            for (const stop of [
                () => tuner.step('up', 1),
                () => tuner.seek('up'),
                () => tuner.tuneTo(100.1)
            ]) {
                tuner.toggleScan();
                assert.equal(tuner.getState().scanOn, true);
                stop();
                assert.equal(tuner.getState().scanOn, false);
            }
            t.mock.timers.tick(100 * tuner.config.scanDwellMs);
        });

        it('does not start without stations', (t) => {
            const logs = captureLogs(t, 'info');
            t.mock.method(vehicleState, 'current', () => ({
                derived: { region: { name: 'NA', value: 2 } }
            }));
            tuner.toggleScan();
            assert.equal(tuner.getState().scanOn, false);
            assert.ok(logs.find({ scope: 'tuner', message: 'No stations to scan' }));
        });
    });

    describe('the fake AM stations (fixtures/am-stations.json)', () => {
        const stations = loadFixture('am-stations').EU;

        it('are marked fake and lie on the long or the medium wave grid, once each', () => {
            assert.equal(loadFixture('am-stations')._fake, true);
            const kHz = stations.map((station) => station.frequency);
            for (const value of kHz) {
                const segment = [EU_AM_LW, EU_AM].find((s) => value >= s.low && value <= s.high);
                assert.ok(segment, `${value} is in the band`);
                assert.equal((value - segment.low) % segment.step, 0, `${value} is on the grid`);
            }
            assert.equal(new Set(kHz).size, stations.length);
            assert.ok(kHz.some((value) => value <= EU_AM_LW.high));
            assert.ok(kHz.some((value) => value >= EU_AM.low));
        });

        it('have no name and no PI code: the European AM band has no RDS', () => {
            assert.deepEqual(Object.keys(stations[0]), ['frequency']);
        });
    });

    describe('the AM band', () => {
        it('has its own frequency, the two segment grid, and is saved', () => {
            tuner.setBand('AM');
            assert.equal(tuner.getState().freq, 531);
            tuner.step('up', 2);
            assert.equal(tuner.getState().freq, 549);
            assert.deepEqual(
                [
                    settings.currentSettings.radioBand,
                    settings.currentSettings.amFreq,
                    settings.currentSettings.fmFreq
                ],
                ['AM', 549, 87.7]
            );
            tuner.setBand('FM');
            assert.equal(tuner.getState().freq, 87.7);
        });

        it('steps from the end of the long wave to the start of the medium wave and round', () => {
            tuner.setBand('AM');
            assert.equal(tuner.tuneTo(279), true);
            tuner.step('up', 1);
            assert.equal(tuner.getState().freq, 531);
            tuner.step('down', 1);
            assert.equal(tuner.getState().freq, 279);
            tuner.tuneTo(1602);
            tuner.step('up', 1);
            assert.equal(tuner.getState().freq, 153);
            tuner.step('down', 1);
            assert.equal(tuner.getState().freq, 1602);
        });

        it('does not tune to a frequency between the two segments or off the step', () => {
            tuner.setBand('AM');
            for (const khz of [300, 530, 532, 1611, 100]) {
                assert.equal(tuner.tuneTo(khz), false, String(khz));
            }
            assert.equal(tuner.getState().freq, 531);
        });

        it('moves a saved frequency off the grid to the nearest one of either segment', () => {
            for (const [saved, expected] of [
                [530, 531],
                [290, 279],
                [500, 531],
                [100, 153]
            ]) {
                settings.currentSettings.amFreq = saved;
                tuner.reset();
                tuner.setBand('AM');
                assert.equal(tuner.getState().freq, expected, String(saved));
            }
        });

        it('seeks the next fake station, across the segments, with no name', (t) => {
            useMockTimers(t);
            tuner.setBand('AM');
            tuner.tuneTo(261);
            tuner.seek('up');
            assert.equal(tuner.getState().operationMode, 'SEEK_UP_MODE');
            t.mock.timers.tick(tuner.config.seekMs);
            const state = tuner.getState();
            assert.deepEqual(
                [state.freq, state.operationMode, state.stationName],
                [549, 'NORMAL_MODE', '']
            );
            tuner.tuneTo(153);
            tuner.seek('down');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.equal(tuner.getState().freq, 1593);
            assert.equal(tuner.currentStation(), undefined);
        });

        it('scans the fake stations', (t) => {
            useMockTimers(t);
            tuner.setBand('AM');
            tuner.toggleScan();
            assert.equal(tuner.getState().scanOn, true);
            t.mock.timers.tick(tuner.config.seekMs);
            assert.deepEqual(
                [tuner.getState().freq, tuner.getState().operationMode],
                [549, 'SCAN_RECEIVE_MODE']
            );
            tuner.toggleScan();
            assert.equal(tuner.getState().scanOn, false);
        });

        it('refuses a band it does not know', () => {
            assert.throws(() => tuner.setBand('HAR'), /Not a band/);
        });
    });

    describe('the AM Auto Memory', () => {
        it('starts empty and is updated on the AM band only', (t) => {
            const logs = captureLogs(t, 'warn');
            assert.deepEqual(tuner.getState().autoMemory, { status: 'NONE', list: [] });
            assert.equal(tuner.updateAutoMemory(), false);
            assert.ok(logs.find({ scope: 'tuner', message: /AM band only/ }));
        });

        it('takes config.autoMemoryMs, announces both ends, and keeps the frequency', (t) => {
            useMockTimers(t);
            const events = listen(t);
            tuner.setBand('AM');
            tuner.tuneTo(1089);
            events.length = 0;
            assert.equal(tuner.updateAutoMemory(), true);
            assert.equal(tuner.getState().autoMemory.status, 'UPDATING');
            t.mock.timers.tick(tuner.config.autoMemoryMs - 1);
            assert.equal(tuner.getState().autoMemory.status, 'UPDATING');
            t.mock.timers.tick(1);
            const state = tuner.getState();
            assert.deepEqual([state.autoMemory.status, state.freq], ['AVAILABLE', 1089]);
            assert.deepEqual(state.autoMemory.list, tuner.frequencies('AM'));
            assert.deepEqual(
                events.map((e) => [e.type, e.operationMode]),
                [
                    ['autoMemory', 'AUTO_M_MODE'],
                    ['status', 'AUTO_M_MODE'],
                    ['status', 'NORMAL_MODE'],
                    ['autoMemory', 'NORMAL_MODE']
                ]
            );
        });

        it('keeps the old list when an update is cut short', (t) => {
            useMockTimers(t);
            tuner.setBand('AM');
            tuner.updateAutoMemory();
            t.mock.timers.tick(tuner.config.autoMemoryMs);
            tuner.updateAutoMemory();
            tuner.step('up', 1);
            assert.equal(tuner.getState().autoMemory.status, 'AVAILABLE');
            assert.equal(tuner.getState().autoMemory.list.length, tuner.frequencies('AM').length);
        });

        it('reads the saved list and drops what is not on the grid', () => {
            settings.currentSettings.amAutoMemory = [549, 300, 'x', 1089];
            tuner.reset();
            assert.deepEqual(tuner.getState().autoMemory, {
                status: 'AVAILABLE',
                list: [549, 1089]
            });
        });
    });

    describe('the settings AF, REG and TA', () => {
        it('change and are announced, one signal per change', (t) => {
            const events = [];
            t.after(tuner.onChange((event) => events.push(event)));
            assert.equal(tuner.setSetting('AF_SETTING', 'ON'), true);
            assert.equal(tuner.setSetting('TA_SETTING', 'ON'), true);
            assert.deepEqual(events, [
                { type: 'setting', setting: 'AF_SETTING' },
                { type: 'setting', setting: 'TA_SETTING' }
            ]);
            assert.deepEqual(tuner.getState().settings, {
                AF_SETTING: 'ON',
                REG_SETTING: 'OFF',
                TA_SETTING: 'ON'
            });
        });

        it('REG changes only while AF is on', (t) => {
            captureLogs(t, 'warn');
            assert.equal(tuner.setSetting('REG_SETTING', 'ON'), false);
            assert.equal(tuner.getState().settings.REG_SETTING, 'OFF');
            tuner.setSetting('AF_SETTING', 'ON');
            assert.equal(tuner.setSetting('REG_SETTING', 'ON'), true);
            assert.equal(tuner.getState().settings.REG_SETTING, 'ON');
        });

        it('refuses a setting or a mode it does not have', () => {
            assert.throws(() => tuner.setSetting('HD_SETTING', 'ON'), /Not a setting/);
            assert.throws(() => tuner.setSetting('AF_SETTING', 'NONE'), /Not a setting/);
            assert.throws(() => tuner.setSetting('toString', 'ON'), /Not a setting/);
        });
    });
});
