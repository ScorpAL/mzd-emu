const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const fmradioApp = require('./fmradioApp');
const systemApp = require('./systemApp');
const dispatcher = require('../dispatcher');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const tuner = require('../services/tuner');
const settings = require('../services/settings');
const { CONTRACT, assertSendMatches } = require('../../testing/guiContract');
const { captureLogs } = require('../../testing/logs');
const {
    createMockWs,
    contextPaths,
    msgIds,
    messageOf,
    payloadOf
} = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStackPaths } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');

// The tuner starts from the registry defaults, whatever user-settings.json (MZD_USER_SETTINGS) holds.
function startFromDefaults() {
    const { fmFreq, amFreq, radioBand, amAutoMemory } = settings.DEFAULT_SETTINGS;
    Object.assign(settings.currentSettings, { fmFreq, amFreq, radioBand, amAutoMemory });
    tuner.reset();
}

// A GUI event through the dispatcher, as the GUI sends it (uiaId fmradio unless it says another).
function send(ws, eventId, payload, uiaId = 'fmradio') {
    dispatcher(ws, uiaId, eventId, payload === undefined ? {} : { payload });
}

// The messages of one message id, in order.
function messagesOf(ws, msgId) {
    return ws.messages.filter((m) => m.msgId === msgId).map((m) => m.params.payload);
}

// The tuner status payloads, as [operationMode, freq, stationName].
function tunerStatuses(ws) {
    return messagesOf(ws, 'RadioTunerStatus').map((p) => [
        p.radioTunerStatus.operationMode,
        p.radioTunerStatus.freq,
        p.radioTunerStatus.stationName
    ]);
}

describe('fmradioApp', () => {
    useCleanState();
    beforeEach(() => {
        startFromDefaults();
        fmradioApp.register();
    });

    // Every test checks what the server sent against what the GUI reads.
    function open(t) {
        useMockTimers(t);
        const ws = createMockWs();
        t.after(() => {
            assertSendMatches(ws.messages);
            ws.close();
        });
        systemApp.events.SelectEntertainment(ws);
        return ws;
    }

    describe('becoming the source', () => {
        it('makes the Entertainment item available once the application exists', () => {
            statusMenu.implemented.fmradio = false;
            assert.equal(statusMenu.isAvailable('fmradio'), false);
            fmradioApp.register();
            assert.equal(statusMenu.isAvailable('fmradio'), true);
        });

        it('Home > Entertainment opens FM on the first run: state, playing mark, NowPlaying', (t) => {
            const ws = open(t);
            assert.deepEqual(msgIds(ws), [
                'RegionInformation',
                'SettingStatus',
                'SettingStatus',
                'SettingStatus',
                'ScanStatus',
                'RadioTunerStatus',
                'MetaDataInformation',
                'StatusUpdateAudioSource'
            ]);
            assert.deepEqual(contextPaths(ws), ['fmradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
            assert.equal(payloadOf(ws, 'RegionInformation').region, 'REGION_EU');
            assert.deepEqual(
                messagesOf(ws, 'SettingStatus').map((p) => p.setting_type),
                ['AF_SETTING', 'REG_SETTING', 'TA_SETTING']
            );
            assert.deepEqual(payloadOf(ws, 'StatusUpdateAudioSource'), {
                statusAudio: { audioSource: 'FMRadio', audioActive: 'Play' }
            });
            assert.deepEqual(payloadOf(ws, 'RadioTunerStatus'), {
                radioTunerStatus: {
                    freq: 87.7,
                    stationName: '',
                    relayName: '',
                    nickName: '',
                    operationMode: 'NORMAL_MODE',
                    picode: 0
                }
            });
        });

        it('opens the saved source: FM on the saved frequency after a restart', (t) => {
            settings.currentSettings.fmFreq = 96.1;
            tuner.reset();
            const ws = open(t);
            assert.deepEqual(tunerStatuses(ws), [['NORMAL_MODE', 96.1, 'FAKE FM 11']]);
        });

        it('the Entertainment list item opens it too, and parks nothing the first time', (t) => {
            useMockTimers(t);
            const ws = createMockWs();
            t.after(() => assertSendMatches(ws.messages));
            setBackStack(['system', 'HomeScreen'], ['system', 'Entertainment']);
            send(ws, 'SelectRadioFM', undefined, 'system');
            assert.deepEqual(contextPaths(ws), ['fmradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
            assert.equal(
                ws.messages.some((m) => m.ctxtId === 'Idle'),
                false
            );
        });

        it('boot sends the application its Idle frame', () => {
            const ws = createMockWs();
            audioSourceManager.preloadIdle(ws);
            assert.ok(
                ws.messages.some((m) => m.uiaId === 'fmradio' && m.ctxtId === 'Idle'),
                'fmradio/Idle'
            );
            assertSendMatches(ws.messages);
        });

        it('follows the tuner for as long as the connection is open', (t) => {
            const ws = open(t);
            const count = ws.messages.length;
            tuner.tuneTo(96.1);
            assert.equal(ws.messages.length, count + 2);
            ws.close();
            tuner.tuneTo(96.9);
            assert.equal(ws.messages.length, count + 2);
        });
    });

    describe('seek, scan and the hold', () => {
        it('SelectSeekNext: the seek status, then the station, and the GUI is told to ask for its text', (t) => {
            const ws = open(t);
            const before = ws.messages.length;
            send(ws, 'SelectSeekNext');
            t.mock.timers.tick(tuner.config.seekMs);
            const sent = ws.messages.slice(before);
            assert.deepEqual(
                sent.map((m) => m.msgId),
                ['RadioTunerStatus', 'RadioTunerStatus', 'MetaDataInformation']
            );
            assert.deepEqual(tunerStatuses({ messages: sent }), [
                ['SEEK_UP_MODE', 87.7, ''],
                ['NORMAL_MODE', 88.1, 'FAKE FM 01']
            ]);
            assert.equal(payloadOf(ws, 'MetaDataInformation').metaDataStatus, 'PSD_TEXT_UPDATED');
        });

        it('SelectSeekPrevious seeks down, and wraps', (t) => {
            const ws = open(t);
            send(ws, 'SelectSeekPrevious');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.deepEqual(tunerStatuses(ws).slice(-2), [
                ['SEEK_DOWN_MODE', 87.7, ''],
                ['NORMAL_MODE', 106.5, 'FAKE FM 24']
            ]);
        });

        it('the hold seeks until it stops', (t) => {
            const ws = open(t);
            send(ws, 'ForcedSeekNextStart');
            t.mock.timers.tick(tuner.config.seekMs);
            t.mock.timers.tick(tuner.config.seekMs);
            send(ws, 'ForcedSeekNextStop');
            t.mock.timers.tick(10 * tuner.config.seekMs);
            const modes = tunerStatuses(ws)
                .slice(1)
                .map(([mode]) => mode);
            assert.deepEqual(modes, [
                'SEEK_UP_MODE',
                'NORMAL_MODE',
                'SEEK_UP_MODE',
                'NORMAL_MODE',
                'SEEK_UP_MODE',
                'NORMAL_MODE'
            ]);
            send(ws, 'ForcedSeekPreviousStart');
            send(ws, 'ForcedSeekPreviousStop');
            t.mock.timers.tick(10 * tuner.config.seekMs);
            assert.equal(tuner.getState().operationMode, 'NORMAL_MODE');
        });

        it('SelectScan: ScanStatus on, the sweep and the stations, ScanStatus off on the second press', (t) => {
            const ws = open(t);
            const before = ws.messages.length;
            send(ws, 'SelectScan');
            t.mock.timers.tick(tuner.config.seekMs);
            send(ws, 'SelectScan');
            const sent = { messages: ws.messages.slice(before) };
            assert.deepEqual(
                messagesOf(sent, 'ScanStatus').map((p) => p.ScanOn),
                [true, false]
            );
            assert.deepEqual(
                tunerStatuses(sent).map(([mode]) => mode),
                ['SCAN_UP_MODE', 'SCAN_RECEIVE_MODE', 'NORMAL_MODE']
            );
            assert.deepEqual(tuner.getState().freq, 88.1);
        });
    });

    describe('the Tune screen', () => {
        it('SelectTune pushes Tune; TuneUp and TuneDown move by stepCount and answer one status', (t) => {
            const ws = open(t);
            send(ws, 'SelectTune');
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'fmradio/Tune']);
            const before = ws.messages.length;
            send(ws, 'TuneUp', { stepCount: 3, HD_ON: false, FMFrequency: 87.7 });
            assert.deepEqual(tunerStatuses({ messages: ws.messages.slice(before) }), [
                ['NORMAL_MODE', 88.0, '']
            ]);
            send(ws, 'TuneDown', { stepCount: 1 });
            assert.equal(tuner.getState().freq, 87.9);
            assert.equal(settings.currentSettings.fmFreq, 87.9);
        });

        it('a TuneUp without a step count is logged and does nothing', (t) => {
            const logs = captureLogs(t, 'warn');
            const ws = open(t);
            const before = ws.messages.length;
            send(ws, 'TuneUp');
            assert.equal(ws.messages.length, before);
            assert.ok(logs.find({ level: 'warn', scope: 'fmradio' }));
        });

        it('Back returns to NowPlaying', (t) => {
            const ws = open(t);
            send(ws, 'SelectTune');
            send(ws, 'Global.GoBack', undefined, 'common');
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
        });
    });

    describe('the buttons that leave the screen', () => {
        it('the source button opens the Entertainment list on top, and Back returns', (t) => {
            const ws = open(t);
            send(ws, 'SelectSource');
            assert.deepEqual(contextPaths(ws).slice(-1), ['system/Entertainment']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'system/Entertainment']);
            send(ws, 'Global.GoBack', undefined, 'common');
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
        });

        it('the settings button opens the Sound tab on top, and Back returns', (t) => {
            const ws = open(t);
            send(ws, 'SelectSettings');
            assert.deepEqual(contextPaths(ws).slice(-1), ['audiosettings/SoundTab']);
            send(ws, 'Global.GoBack', undefined, 'common');
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
        });

        it('Home clears the stack, and the source stays the saved one', (t) => {
            const ws = open(t);
            send(ws, 'Global.IntentHome', undefined, 'common');
            assert.deepEqual(backStackPaths(), ['system/HomeScreen']);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
        });

        it('choosing FM again from the list starts over on the saved frequency', (t) => {
            const ws = open(t);
            send(ws, 'SelectSource');
            send(ws, 'SelectRadioFM', undefined, 'system');
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
        });
    });

    describe('the settings screen', () => {
        it('SelectFMSettings pushes Settings', (t) => {
            const ws = open(t);
            send(ws, 'SelectFMSettings');
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/Settings']);
        });

        it('AF and REG: REG only while AF is on, one SettingStatus per change', (t) => {
            const ws = open(t);
            const logs = captureLogs(t, 'info');
            const before = ws.messages.length;
            send(ws, 'TurnOnREG');
            assert.equal(ws.messages.length, before);
            send(ws, 'TurnOnAF');
            send(ws, 'TurnOnREG');
            send(ws, 'TurnOffREG');
            send(ws, 'TurnOffAF');
            assert.deepEqual(messagesOf({ messages: ws.messages.slice(before) }, 'SettingStatus'), [
                { setting_type: 'AF_SETTING', setting_mode: 'ON' },
                { setting_type: 'REG_SETTING', setting_mode: 'ON' },
                { setting_type: 'REG_SETTING', setting_mode: 'OFF' },
                { setting_type: 'AF_SETTING', setting_mode: 'OFF' }
            ]);
            assert.ok(logs.find({ scope: 'tuner', message: /REG changes only while AF is on/ }));
        });

        it('the traffic alert button: On, Off, and the plain toggle', (t) => {
            const ws = open(t);
            const before = ws.messages.length;
            send(ws, 'SelectTrafficAlertOn');
            send(ws, 'SelectTrafficAlertOff');
            send(ws, 'SelectTrafficAlert');
            send(ws, 'SelectTrafficAlert');
            assert.deepEqual(
                messagesOf({ messages: ws.messages.slice(before) }, 'SettingStatus').map(
                    (p) => p.setting_mode
                ),
                ['ON', 'OFF', 'ON', 'OFF']
            );
        });

        it('the settings are sent again, with their state, when the application is opened again', (t) => {
            const ws = open(t);
            send(ws, 'TurnOnAF');
            const again = createMockWs();
            t.after(() => assertSendMatches(again.messages));
            audioSourceManager.activate(again, 'fmradio');
            assert.deepEqual(
                messagesOf(again, 'SettingStatus').map((p) => p.setting_mode),
                ['ON', 'OFF', 'OFF']
            );
        });
    });

    describe('the station list and the genres', () => {
        it('SelectStationList pushes StationList, then says the list is available', (t) => {
            const ws = open(t);
            const before = ws.messages.length;
            send(ws, 'SelectStationList');
            const sent = ws.messages
                .slice(before)
                .filter((m) => m.msgType !== 'transition' && m.msgType !== 'focusStack');
            assert.deepEqual(
                sent.map((m) => m.ctxtId || m.msgId),
                ['StationList', 'StationListStatusInfo']
            );
            assert.deepEqual(sent[1].params.payload, { StationListStatus: 'AVAILABLE' });
        });

        it('a station of the list: tunes to it and goes back to NowPlaying', (t) => {
            const ws = open(t);
            send(ws, 'SelectStationList');
            send(ws, 'SelectStationName', {
                FMStationName: 'FAKE FM 11',
                FMStationData: { FMFrequency: 96.1, FMPiCode: 4107, FMHDSpsNo: 'SPS_NONE' }
            });
            assert.deepEqual(tunerStatuses(ws).slice(-1), [['NORMAL_MODE', 96.1, 'FAKE FM 11']]);
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
        });

        it('a station without a frequency, or off the grid, is refused and the list stays', (t) => {
            const logs = captureLogs(t, 'warn');
            const ws = open(t);
            send(ws, 'SelectStationList');
            send(ws, 'SelectStationName', { FMStationName: 'x' });
            send(ws, 'SelectStationName', { FMStationData: { FMFrequency: 96.15 } });
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'fmradio/StationList']);
            assert.equal(logs.count({ level: 'warn', scope: 'fmradio' }), 1);
            assert.equal(logs.count({ level: 'warn', scope: 'tuner' }), 1);
        });

        it('a genre: GenreList, then back to the list with PtyStatus; All is genre 0', (t) => {
            const ws = open(t);
            send(ws, 'SelectStationList');
            send(ws, 'SelectChangeGenre');
            assert.deepEqual(backStackPaths(), [
                'fmradio/NowPlaying',
                'fmradio/StationList',
                'fmradio/GenreList'
            ]);
            send(ws, 'SelectStationGenre', { genreName: 11 });
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'fmradio/StationList']);
            send(ws, 'SelectChangeGenre');
            send(ws, 'SelectStationAll');
            assert.deepEqual(messagesOf(ws, 'PtyStatus'), [
                { received_pty: 11 },
                { received_pty: 0 }
            ]);
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/StationList']);
        });

        it('a genre or a genre list outside the station list is logged, not emulated', (t) => {
            const logs = captureLogs(t, 'info');
            const ws = open(t);
            send(ws, 'SelectChangeGenre');
            send(ws, 'SelectStationGenre', { genreName: 3 });
            assert.deepEqual(messagesOf(ws, 'PtyStatus'), []);
            assert.equal(
                logs.count({ level: 'info', scope: 'fmradio', message: /not emulated/ }),
                2
            );
        });

        it('a genre that is no index is refused', (t) => {
            const logs = captureLogs(t, 'warn');
            const ws = open(t);
            send(ws, 'SelectStationList');
            send(ws, 'SelectChangeGenre');
            send(ws, 'SelectStationGenre', { genreName: 'Pop' });
            assert.equal(logs.count({ level: 'warn', scope: 'fmradio' }), 1);
            assert.deepEqual(backStackPaths().slice(-1), ['fmradio/GenreList']);
        });
    });

    describe('the centre of the dial', () => {
        it('StationFrequencyShortPress at Tune shows the screen below it again', (t) => {
            const ws = open(t);
            send(ws, 'SelectTune');
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'fmradio/Tune']);
            send(ws, 'StationFrequencyShortPress');
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
        });

        it('outside the dial it changes nothing', (t) => {
            const ws = open(t);
            const before = ws.messages.length;
            send(ws, 'StationFrequencyShortPress');
            assert.equal(ws.messages.length, before);
        });
    });

    describe('the buttons that are not emulated', () => {
        it('are logged by the routing table with their reason, and send nothing', (t) => {
            const logs = captureLogs(t, 'info');
            const ws = open(t);
            const before = ws.messages.length;
            for (const eventId of [
                'SelectFavorites',
                'SelectFavoritesStation',
                'NoFavoriteSelected',
                'SelectAutoMemory'
            ]) {
                send(ws, eventId);
            }
            send(ws, 'Global.AddToFavorites', undefined, 'common');
            assert.equal(ws.messages.length, before);
            assert.equal(logs.count({ scope: 'dispatcher', message: /is not emulated/ }), 5);
            assert.equal(logs.count({ level: 'warn', scope: 'dispatcher' }), 0);
        });
    });

    describe('every event of the GUI', () => {
        it('is answered, with the keys the GUI reads, whatever the payload', (t) => {
            const logs = captureLogs(t, 'warn');
            const ws = open(t);
            const events = [
                ...CONTRACT.apps.fmradio.events,
                ...CONTRACT.apps.fmradio.eventsViaVariables
            ];
            for (const payload of [undefined, { stepCount: 1 }, { genreName: 2 }]) {
                for (const eventId of events) {
                    send(ws, eventId, payload);
                }
            }
            assert.equal(logs.count({ level: 'warn', scope: 'dispatcher' }), 0);
            assert.ok(messageOf(ws, 'RadioTunerStatus'));
        });
    });
});
