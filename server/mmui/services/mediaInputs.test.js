const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const mediaInputs = require('./mediaInputs');
const { withProfile } = require('../../testing/vehicle');
const { useCleanState } = require('../../testing/state');

describe('mediaInputs', () => {
    useCleanState();

    it('starts with the phone of the vehicle profile and nothing plugged into AUX', () => {
        for (const link of [true, false]) {
            withProfile({ signals: { phone: { bluetoothConnected: link } } });
            assert.deepEqual(mediaInputs.getState(), {
                phoneConnected: link,
                auxPlugged: false,
                phoneSignal: 4,
                phoneBattery: 4,
                phoneCharging: false
            });
        }
    });

    it('the panel overrides the phone and the AUX plug, and each change is announced', () => {
        const seen = [];
        const stop = mediaInputs.onChange((state) => seen.push(state));
        withProfile({ signals: { phone: { bluetoothConnected: true } } });

        mediaInputs.setPhoneConnected(false);
        mediaInputs.setAuxPlugged(true);
        assert.deepEqual(seen, [
            {
                phoneConnected: false,
                auxPlugged: false,
                phoneSignal: 4,
                phoneBattery: 4,
                phoneCharging: false
            },
            {
                phoneConnected: false,
                auxPlugged: true,
                phoneSignal: 4,
                phoneBattery: 4,
                phoneCharging: false
            }
        ]);

        stop();
        mediaInputs.setPhoneConnected(true);
        assert.equal(seen.length, 2, 'a stopped listener hears nothing');
        assert.deepEqual(mediaInputs.getState(), {
            phoneConnected: true,
            auxPlugged: true,
            phoneSignal: 4,
            phoneBattery: 4,
            phoneCharging: false
        });
    });

    it('ignores a value that is not a boolean', () => {
        const seen = [];
        const stop = mediaInputs.onChange((state) => seen.push(state));
        for (const value of [1, 'true', null, undefined, {}]) {
            mediaInputs.setPhoneConnected(value);
            mediaInputs.setAuxPlugged(value);
        }
        stop();
        assert.deepEqual(seen, []);
        assert.equal(mediaInputs.getState().auxPlugged, false);
    });

    it('reset() goes back to the profile and an unplugged socket', () => {
        withProfile({ signals: { phone: { bluetoothConnected: true } } });
        mediaInputs.setPhoneConnected(false);
        mediaInputs.setAuxPlugged(true);
        mediaInputs.reset();
        assert.deepEqual(mediaInputs.getState(), {
            phoneConnected: true,
            auxPlugged: false,
            phoneSignal: 4,
            phoneBattery: 4,
            phoneCharging: false
        });
    });

    it('the phone signal and battery take whole levels (signal 0 to 5, battery 0 to 4) only', () => {
        mediaInputs.setPhoneSignal(2);
        mediaInputs.setPhoneBattery(0);
        for (const bad of [-1, 6, 2.5, '3', null]) {
            mediaInputs.setPhoneSignal(bad);
            mediaInputs.setPhoneBattery(bad);
        }
        mediaInputs.setPhoneBattery(5);
        mediaInputs.setPhoneSignal(5);
        assert.equal(mediaInputs.getState().phoneSignal, 5);
        mediaInputs.setPhoneSignal(2);
        assert.equal(mediaInputs.getState().phoneSignal, 2);
        assert.equal(mediaInputs.getState().phoneBattery, 0);
    });
});
