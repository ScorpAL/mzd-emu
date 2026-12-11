const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const amradioApp = require('./amradioApp');
const fmradioApp = require('./fmradioApp');
const dispatcher = require('../dispatcher');
const statusMenu = require('../services/statusMenu');
const tuner = require('../services/tuner');
const settings = require('../services/settings');
const radioPlugin = require('../../dbapi/radioPlugin');
const { assertSendMatches, assertDbapiReply } = require('../../testing/guiContract');
const { createMockWs, contextPaths, msgIds, payloadOf } = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStackPaths } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');

// The tuner starts from the registry defaults, whatever user-settings.json (MZD_USER_SETTINGS) holds.
function startFromDefaults() {
    const { fmFreq, amFreq, radioBand, amAutoMemory } = settings.DEFAULT_SETTINGS;
    Object.assign(settings.currentSettings, { fmFreq, amFreq, radioBand, amAutoMemory });
    tuner.reset();
}

// A GUI event through the dispatcher, as the GUI sends it (uiaId amradio unless it says another).
function send(ws, eventId, payload, uiaId = 'amradio') {
    dispatcher(ws, uiaId, eventId, payload === undefined ? {} : { payload });
}

function messagesOf(ws, msgId) {
    return ws.messages.filter((m) => m.msgId === msgId).map((m) => m.params.payload);
}

// The tuner status payloads, as [operationMode, freq].
function tunerStatuses(ws) {
    return messagesOf(ws, 'RadioTunerStatus').map((p) => [
        p.radioTunerStatus.operationMode,
        p.radioTunerStatus.freq
    ]);
}

describe('amradioApp', () => {
    useCleanState();
    beforeEach(() => {
        startFromDefaults();
        fmradioApp.register();
        amradioApp.register();
    });

    // Every test checks what the server sent against what the GUI reads.
    function open(t) {
        useMockTimers(t);
        const ws = createMockWs();
        t.after(() => {
            assertSendMatches(ws.messages);
            ws.close();
        });
        setBackStack(['system', 'HomeScreen'], ['system', 'Entertainment']);
        send(ws, 'SelectRadioAM', undefined, 'system');
        return ws;
    }

    describe('becoming the source', () => {
        it('makes the Entertainment item available once the application exists', () => {
            statusMenu.implemented.amradio = false;
            assert.equal(statusMenu.isAvailable('amradio'), false);
            amradioApp.register();
            assert.equal(statusMenu.isAvailable('amradio'), true);
        });

        it('opens AM: region, traffic alert, scan flag, tuner status (no PI code), playing mark, NowPlaying', (t) => {
            const ws = open(t);
            assert.deepEqual(msgIds(ws), [
                'RegionInformation',
                'TAStatusInfo',
                'ScanStatus',
                'RadioTunerStatus',
                'StatusUpdateAudioSource'
            ]);
            // The source that played before is parked in Idle first (audioSourceManager).
            assert.deepEqual(contextPaths(ws), ['fmradio/Idle', 'amradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying']);
            assert.equal(payloadOf(ws, 'RegionInformation').region, 'REGION_EU');
            assert.deepEqual(payloadOf(ws, 'TAStatusInfo'), { taStatus: 'TA_OFF' });
            assert.deepEqual(payloadOf(ws, 'StatusUpdateAudioSource'), {
                statusAudio: { audioSource: 'AMRadio', audioActive: 'Play' }
            });
            assert.deepEqual(payloadOf(ws, 'RadioTunerStatus'), {
                radioTunerStatus: {
                    freq: 531,
                    stationName: '',
                    relayName: '',
                    nickName: '',
                    operationMode: 'NORMAL_MODE'
                }
            });
            assert.equal(tuner.getState().band, 'AM');
        });

        it('sends the traffic alert state of the radio service', (t) => {
            tuner.setSetting('TA_SETTING', 'ON');
            const ws = open(t);
            assert.deepEqual(payloadOf(ws, 'TAStatusInfo'), { taStatus: 'TA_ON' });
        });

        it('opens the saved frequency after a restart', (t) => {
            settings.currentSettings.amFreq = 1089;
            tuner.reset();
            const ws = open(t);
            assert.deepEqual(tunerStatuses(ws), [['NORMAL_MODE', 1089]]);
        });
    });

    describe('the screens', () => {
        it('the source button shows the Entertainment list, the settings button the Sound tab', (t) => {
            const ws = open(t);
            send(ws, 'SelectSource');
            send(ws, 'SelectSettings');
            assert.deepEqual(contextPaths(ws).slice(2), [
                'system/Entertainment',
                'audiosettings/SoundTab'
            ]);
        });

        it('Tune opens the dial; a frequency chosen there goes back to NowPlaying', (t) => {
            const ws = open(t);
            send(ws, 'SelectTune');
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying', 'amradio/Tune']);
            send(ws, 'StationFrequencyShortPress');
            assert.deepEqual(contextPaths(ws).slice(2), ['amradio/Tune', 'amradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying']);
        });

        it('StationFrequencyShortPress outside the dial changes nothing', (t) => {
            const ws = open(t);
            send(ws, 'StationFrequencyShortPress');
            assert.deepEqual(contextPaths(ws).slice(1), ['amradio/NowPlaying']);
        });

        it('leaving NowPlaying for Tune or the list ends a seek or a scan', (t) => {
            const ws = open(t);
            send(ws, 'SelectScan');
            assert.equal(tuner.getState().scanOn, true);
            send(ws, 'SelectTune');
            assert.deepEqual(
                [tuner.getState().scanOn, tuner.getState().operationMode],
                [false, 'NORMAL_MODE']
            );
            send(ws, 'StationFrequencyShortPress');
            send(ws, 'SelectSeekNext');
            send(ws, 'SelectAutoMemory');
            assert.equal(tuner.getState().operationMode, 'NORMAL_MODE');
            assert.deepEqual(messagesOf(ws, 'ScanStatus').slice(-2), [
                { ScanOn: false },
                { ScanOn: false }
            ]);
        });
    });

    describe('tuning', () => {
        it('TuneUp and TuneDown step the grid, across the long wave and the medium wave', (t) => {
            const ws = open(t);
            tuner.tuneTo(279);
            send(ws, 'TuneUp', { stepCount: 1 });
            send(ws, 'TuneDown', { stepCount: 1 });
            send(ws, 'TuneDown', { stepCount: 2 });
            assert.deepEqual(tunerStatuses(ws).slice(-3), [
                ['NORMAL_MODE', 531],
                ['NORMAL_MODE', 279],
                ['NORMAL_MODE', 261]
            ]);
        });

        it('a step count that is not a number is ignored', (t) => {
            const ws = open(t);
            const before = tunerStatuses(ws).length;
            send(ws, 'TuneUp', { stepCount: 'x' });
            send(ws, 'TuneUp');
            assert.equal(tunerStatuses(ws).length, before);
        });

        it('seek sends the scan flag off, sweeps, and settles on the next fake station', (t) => {
            const ws = open(t);
            send(ws, 'SelectSeekNext');
            assert.deepEqual(messagesOf(ws, 'ScanStatus').slice(-1), [{ ScanOn: false }]);
            t.mock.timers.tick(tuner.config.seekMs);
            assert.deepEqual(tunerStatuses(ws).slice(-2), [
                ['SEEK_UP_MODE', 531],
                ['NORMAL_MODE', 549]
            ]);
            send(ws, 'SelectSeekPrevious');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.deepEqual(tunerStatuses(ws).slice(-1), [['NORMAL_MODE', 261]]);
        });

        it('holding a seek button repeats the seek until it is released', (t) => {
            const ws = open(t);
            send(ws, 'ForcedSeekNextStart');
            t.mock.timers.tick(tuner.config.seekMs * 2);
            send(ws, 'ForcedSeekNextStop');
            t.mock.timers.tick(tuner.config.seekMs * 3);
            assert.equal(tuner.getState().freq, 603);
        });

        it('scan visits the fake stations and stops on the second press', (t) => {
            const ws = open(t);
            send(ws, 'SelectScan');
            t.mock.timers.tick(tuner.config.seekMs);
            assert.deepEqual(tunerStatuses(ws).slice(-1), [['SCAN_RECEIVE_MODE', 549]]);
            send(ws, 'SelectScan');
            assert.deepEqual(messagesOf(ws, 'ScanStatus').slice(-2), [
                { ScanOn: true },
                { ScanOn: false }
            ]);
            assert.equal(tuner.getState().operationMode, 'NORMAL_MODE');
        });
    });

    describe('traffic alert', () => {
        it('On and Off set the setting of the radio service and answer with TAStatusInfo', (t) => {
            const ws = open(t);
            send(ws, 'SelectTrafficAlertOn');
            send(ws, 'SelectTrafficAlertOff');
            assert.deepEqual(messagesOf(ws, 'TAStatusInfo').slice(-2), [
                { taStatus: 'TA_ON' },
                { taStatus: 'TA_OFF' }
            ]);
            assert.equal(tuner.getState().settings.TA_SETTING, 'OFF');
        });

        it('the FM application shows the same setting', (t) => {
            const ws = open(t);
            send(ws, 'SelectTrafficAlertOn');
            assert.equal(tuner.getState().settings.TA_SETTING, 'ON');
        });
    });

    describe('Auto Memory', () => {
        it('opens empty, as the firmware has no list before the first update', (t) => {
            const ws = open(t);
            send(ws, 'SelectAutoMemory');
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying', 'amradio/AutoMemory']);
            assertDbapiReply('radio', 'AmAutoMemoryList', radioPlugin.AmAutoMemoryList({}));
            assert.equal(radioPlugin.AmAutoMemoryList({}).eCode, -9998);
            assert.equal(messagesOf(ws, 'AutoMStatusInfo').length, 0);
        });

        it('UpdateAutoMemory goes through UPDATING (AUTO_M_MODE) to AVAILABLE and back to the frequency', (t) => {
            const ws = open(t);
            tuner.tuneTo(837);
            send(ws, 'SelectAutoMemory');
            send(ws, 'UpdateAutoMemory');
            assert.deepEqual(messagesOf(ws, 'AutoMStatusInfo'), [{ AutoMStatus: 'UPDATING' }]);
            assert.equal(tuner.getState().operationMode, 'AUTO_M_MODE');
            t.mock.timers.tick(tuner.config.autoMemoryMs);
            assert.deepEqual(messagesOf(ws, 'AutoMStatusInfo'), [
                { AutoMStatus: 'UPDATING' },
                { AutoMStatus: 'AVAILABLE' }
            ]);
            assert.deepEqual(tunerStatuses(ws).slice(-2), [
                ['AUTO_M_MODE', 837],
                ['NORMAL_MODE', 837]
            ]);
            const reply = radioPlugin.AmAutoMemoryList({});
            assertDbapiReply('radio', 'AmAutoMemoryList', reply);
            assert.equal(reply.totalCount, tuner.frequencies('AM').length);
            assert.deepEqual(
                reply.autoMemoryList.map((item) => item.frequency),
                tuner.frequencies('AM')
            );
        });

        it('the list is saved and is there after a restart', (t) => {
            const ws = open(t);
            send(ws, 'SelectAutoMemory');
            send(ws, 'UpdateAutoMemory');
            t.mock.timers.tick(tuner.config.autoMemoryMs);
            assert.deepEqual(settings.currentSettings.amAutoMemory, tuner.frequencies('AM'));
            tuner.reset();
            assert.equal(tuner.getState().autoMemory.status, 'AVAILABLE');
        });

        it('a station of the list tunes to it and shows NowPlaying again (pushed)', (t) => {
            const ws = open(t);
            send(ws, 'SelectAutoMemory');
            send(ws, 'SelectStationFrequency', {
                AMStationData: { AMFrequency: 900, AMHDSpsNo: 'SPS_NONE', AMPicode: 0 }
            });
            assert.equal(tuner.getState().freq, 900);
            assert.deepEqual(contextPaths(ws).slice(-2), [
                'amradio/AutoMemory',
                'amradio/NowPlaying'
            ]);
            assert.deepEqual(backStackPaths(), [
                'amradio/NowPlaying',
                'amradio/AutoMemory',
                'amradio/NowPlaying'
            ]);
        });

        it('a frequency that is not on the grid, or no frequency, changes nothing', (t) => {
            const ws = open(t);
            send(ws, 'SelectAutoMemory');
            send(ws, 'SelectStationFrequency', { AMStationData: { AMFrequency: 300 } });
            send(ws, 'SelectStationFrequency', {});
            assert.equal(tuner.getState().freq, 531);
            assert.deepEqual(contextPaths(ws).slice(-1), ['amradio/AutoMemory']);
        });

        it('tuning during the update cuts it short and leaves no list', (t) => {
            const ws = open(t);
            send(ws, 'SelectAutoMemory');
            send(ws, 'UpdateAutoMemory');
            send(ws, 'TuneUp', { stepCount: 1 });
            t.mock.timers.tick(10 * tuner.config.autoMemoryMs);
            assert.equal(tuner.getState().autoMemory.status, 'NONE');
            assert.equal(tuner.getState().freq, 540);
        });
    });

    describe('the FM application next to it', () => {
        it('gets no tuner status or scan flag while AM plays, and AM gets none while FM plays', (t) => {
            const am = open(t);
            const fm = createMockWs();
            t.after(() => fm.close());
            fmradioApp.sendState(fm);
            const amBefore = am.messages.length;
            tuner.step('up', 1);
            assert.equal(am.messages.length, amBefore);
            assert.equal(messagesOf(fm, 'RadioTunerStatus').length, 2);
            amradioApp.sendState(am);
            const fmBefore = fm.messages.length;
            tuner.step('up', 1);
            assert.equal(fm.messages.length, fmBefore);
        });
    });

    describe('not emulated', () => {
        it('the favorites, HD, tagging and the Japanese lists log and change nothing', (t) => {
            const ws = open(t);
            const before = ws.messages.length;
            for (const eventId of [
                'SelectFavorites',
                'SelectFavoritesStation',
                'NoFavoriteSelected',
                'SelectHD',
                'SelectiTunesTagging',
                'SelectStationList',
                'SelectChangeStation',
                'SelectUpdateStationList'
            ]) {
                send(ws, eventId);
            }
            assert.equal(ws.messages.length, before);
        });
    });
});
