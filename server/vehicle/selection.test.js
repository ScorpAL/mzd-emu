const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { selectProfileName } = require('./selection');

describe('profile selection', () => {
    it('takes MZD_VEHICLE_PROFILE first', () => {
        assert.deepEqual(
            selectProfileName({
                env: { MZD_VEHICLE_PROFILE: 'my-car' },
                runtime: { vehicleProfile: 'other' }
            }),
            { name: 'my-car', source: 'MZD_VEHICLE_PROFILE' }
        );
    });

    it('takes vehicleProfile of runtime.json when the variable is not set or empty', () => {
        const runtime = { uiPort: 8080, vehicleProfile: 'my-car' };
        assert.deepEqual(selectProfileName({ env: {}, runtime }), {
            name: 'my-car',
            source: 'runtime.json'
        });
        assert.deepEqual(selectProfileName({ env: { MZD_VEHICLE_PROFILE: '' }, runtime }), {
            name: 'my-car',
            source: 'runtime.json'
        });
    });

    it('falls back to "default"', () => {
        assert.deepEqual(selectProfileName({ env: {}, runtime: { uiPort: 8080 } }), {
            name: 'default',
            source: 'default'
        });
        assert.deepEqual(selectProfileName({ env: {} }), { name: 'default', source: 'default' });
    });

    it('rejects a name that is a path or not a string, naming its source', () => {
        for (const name of ['../secret', 'a/b', '.hidden', 'a\\b', 5, '']) {
            assert.throws(
                () => selectProfileName({ env: {}, runtime: { vehicleProfile: name } }),
                /\(from runtime\.json\) is not a plain profile name/,
                String(name)
            );
        }
        assert.throws(
            () => selectProfileName({ env: { MZD_VEHICLE_PROFILE: '../x' } }),
            /\(from MZD_VEHICLE_PROFILE\) is not a plain profile name/
        );
    });
});
