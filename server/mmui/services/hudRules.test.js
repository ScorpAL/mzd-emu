const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { hudTabContext, speedLimitContext } = require('./hudRules');
const { signals } = require('../../vehicle/tables');

const HUD_TYPES = signals.hudType.values.map((entry) => entry.name);

describe('hudRules', () => {
    describe('hudTabContext', () => {
        it('opens no HUD tab when no HUD is fitted, whatever the HUD type', () => {
            for (const hudType of HUD_TYPES) {
                assert.equal(hudTabContext({ installed: false, hudType }), null, hudType);
            }
        });

        it('maps each HUD type to its tab context', () => {
            assert.equal(hudTabContext({ installed: true, hudType: 'CHUD_mono' }), 'HUDTab');
            assert.equal(hudTabContext({ installed: true, hudType: 'CHUD_color' }), 'HUDTabJ36');
            assert.equal(hudTabContext({ installed: true, hudType: 'WHUD_color' }), 'HUDTabJ78');
        });

        it('opens the plain HUD tab for the type "not received" (null), like CHUD_mono', () => {
            assert.equal(hudTabContext({ installed: true, hudType: null }), 'HUDTab');
            assert.equal(hudTabContext({ installed: false, hudType: null }), null);
        });

        it('opens nothing for a HUD type the firmware has no rule for', () => {
            assert.equal(hudTabContext({ installed: true, hudType: 'Other' }), null);
        });
    });

    describe('speedLimitContext', () => {
        const base = {
            hudType: 'WHUD_color',
            vehicleType: 'SETTINGS_VehicleModelType_J78A',
            tsrStatus: 'TSR_Disabled',
            tsrMode: 'TSR_Default'
        };

        it('uses the plain screen only for a windshield HUD in a J78A with TSR off', () => {
            assert.equal(speedLimitContext(base), 'SLI');
            assert.equal(
                speedLimitContext({ ...base, vehicleType: 'SETTINGS_VehicleModelType_J72A' }),
                'SLI_WHUD'
            );
            assert.equal(speedLimitContext({ ...base, tsrStatus: 'TSR_Enabled' }), 'SLI_WHUD');
        });

        it('a new-style TSR mode always selects the HUD screen, even without a colour HUD', () => {
            for (const tsrMode of ['TSR_New', 'TSR_Euro_NCAP']) {
                assert.equal(speedLimitContext({ ...base, tsrMode }), 'SLI_WHUD', tsrMode);
                assert.equal(
                    speedLimitContext({ ...base, hudType: 'CHUD_mono', tsrMode }),
                    'SLI_WHUD',
                    tsrMode
                );
            }
        });

        it('opens nothing without a colour HUD and without a new-style TSR mode', () => {
            assert.equal(speedLimitContext({ ...base, hudType: 'CHUD_mono' }), null);
            assert.equal(speedLimitContext({ ...base, hudType: null }), null);
        });

        it('treats the type "not received" (null) like CHUD_mono, also with a new-style mode', () => {
            assert.equal(
                speedLimitContext({ ...base, hudType: null, tsrMode: 'TSR_New' }),
                'SLI_WHUD'
            );
        });
    });
});
