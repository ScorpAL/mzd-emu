const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const startup = require('./startup');
const clockOffset = require('./clockOffset');
const { withProfile } = require('../../testing/vehicle');
const { createMockWs, msgIds, payloadOf } = require('../../testing/mockWs');
const { useCleanState } = require('../../testing/state');

describe('startup', () => {
    useCleanState();

    it('the startup settings carry region, language, units and vehicle identity', () => {
        const ws = createMockWs();
        startup.sendStartupSettings(ws);
        for (const msgId of [
            'Region',
            'KeyboardLanguage',
            'TimeFormat',
            'Temperature',
            'Distance',
            'VehicleType',
            'Destination',
            'LanguageSupported'
        ]) {
            assert.ok(msgIds(ws).includes(msgId), msgId);
        }
        assert.equal(payloadOf(ws, 'Region').RegionValue, 'Region_Europe');
        assert.equal(payloadOf(ws, 'VehicleType').vtype, 'SETTINGS_VehicleModelType_J78A');
        assert.equal(payloadOf(ws, 'Destination').destination, 'SETTINGS_Destination_EU');
    });

    it('sends the vehicle of the vehicle state, also after it changed', () => {
        withProfile({ car: { model: 'J72A', destination: 'CA' } });
        const ws = createMockWs();
        startup.sendStartupSettings(ws);
        assert.equal(payloadOf(ws, 'VehicleType').vtype, 'SETTINGS_VehicleModelType_J72A');
        assert.equal(payloadOf(ws, 'Destination').destination, 'SETTINGS_Destination_CA');
    });

    describe('the clock', () => {
        it('sends the current epoch moved by the clock offset', (t) => {
            t.mock.method(Date, 'now', () => 1_700_000_000_000);
            t.after(() => clockOffset.reset());
            clockOffset.set(3600);
            const ws = createMockWs();
            startup.sendCurrentTimeEpoch(ws);
            assert.deepEqual(msgIds(ws), ['SendCurrentTimeEpoch']);
            assert.equal(payloadOf(ws, 'SendCurrentTimeEpoch').u32TimestampSec, 1_700_003_600);
        });

        it('is refreshed as often as the firmware refreshes it', () => {
            assert.equal(startup.CLOCK_SYNC_INTERVAL_MS, 60000);
        });
    });
});
