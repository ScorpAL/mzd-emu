const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const phoneLink = require('./phoneLink');
const mediaInputs = require('./mediaInputs');
const settings = require('./settings');
const { useCleanState } = require('../../testing/state');

describe('phoneLink', () => {
    useCleanState();

    it('a phone is connected only when the Bluetooth setting is On and the phone link is up', () => {
        for (const [bluetooth, link, expected] of [
            ['On', true, true],
            ['On', false, false],
            ['Off', true, false],
            ['Off', false, false]
        ]) {
            settings.currentSettings.bluetooth = bluetooth;
            mediaInputs.setPhoneConnected(link);
            assert.equal(phoneLink.isConnected(), expected, `${bluetooth}/${link}`);
        }
    });

    it('names the mock phone', () => {
        assert.equal(phoneLink.deviceName(), 'Mock Phone');
    });
});
