const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const ahaService = require('./ahaService');
const { useCleanState } = require('../../testing/state');

describe('ahaService (what the phone side answers when Aha connects)', () => {
    useCleanState();

    it('starts with the Aha application missing on the phone (EC 85)', () => {
        const { state, choices } = ahaService.getState();
        assert.equal(state, 'notInstalled');
        assert.deepEqual(
            choices.map((choice) => choice.id),
            Object.keys(ahaService.STATES)
        );
        assert.ok(choices.every((choice) => choice.label.length > 0));
    });

    // AhaInternalErrorToErrorReason (libjciuiaaharadio.so 0x792c): the error numbers of the BLM and the service.
    it('turns the error numbers into the reasons of the firmware', () => {
        const reasons = {
            106: 'UserRequested',
            108: 'ConnectionLost',
            112: 'AhaNotFound',
            115: 'UserRequested',
            118: 'NoNetworkAvailable',
            119: 'AhaMaintenance',
            116: 'MobileDeviceError',
            103: 'MobileDeviceError',
            8: 'MobileDeviceError',
            0: 'MobileDeviceError',
            121: 'MobileDeviceError'
        };
        for (const [number, reason] of Object.entries(reasons)) {
            assert.equal(ahaService.errorReasonOf(Number(number)), reason, number);
        }
    });

    it('each state of the panel gives its reason', () => {
        const expected = {
            notInstalled: 'AhaNotFound',
            notLoggedIn: 'MobileDeviceError',
            mobileDeviceError: 'MobileDeviceError',
            noNetwork: 'NoNetworkAvailable',
            maintenance: 'AhaMaintenance'
        };
        for (const [state, reason] of Object.entries(expected)) {
            ahaService.setState(state);
            assert.equal(ahaService.connectReason(), reason, state);
        }
    });

    it('ignores a state it does not know, and tells the listeners about a change', () => {
        const seen = [];
        const stop = ahaService.onChange((change) => seen.push(change.state));
        ahaService.setState('maintenance');
        ahaService.setState('toString');
        ahaService.setState(undefined);
        stop();
        ahaService.setState('noNetwork');
        assert.deepEqual(seen, ['maintenance']);
        assert.equal(ahaService.getState().state, 'noNetwork');
    });
});
