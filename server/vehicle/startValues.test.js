const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { validateProfile } = require('./validate');
const tables = require('./tables');

function load(profile) {
    const result = validateProfile(profile, { label: 'profiles/t.json', fileName: 't' });
    assert.deepEqual(result.errors, []);
    return result;
}

describe('start values', () => {
    describe('the smallest profile {}', () => {
        const result = load({});

        it('is a bare J36 for Europe, as in the user guide', () => {
            assert.deepEqual(result.derived.model, {
                value: 1,
                name: 'J36',
                guiString: 'SETTINGS_VehicleModelType_J36',
                row: 1,
                cmuConfig: 1
            });
            assert.equal(result.derived.destination.name, 'EU');
            assert.equal(result.derived.destination.row, 17);
            assert.equal(result.derived.destination.guiString, 'SETTINGS_Destination_EU');
            assert.equal(result.derived.dsp.file, 'dsp_J36A-NoBose.xml');
            assert.equal(result.derived.dsp.row, 29);
            assert.deepEqual(result.warnings, []);
        });

        it('fills every field with its firmware start value', () => {
            assert.deepEqual(result.profile, {
                name: 't',
                description: '',
                car: { model: 'J36', destination: 'EU', steeringWheel: 'LHD' },
                equipment: [],
                signals: {
                    hud: { installed: false, type: null },
                    tsr: { status: 'TSR_Disabled', mode: 'TSR_Default' },
                    cdDvdUnit: { dvdConfigStatus: 'DEVICE_NOT_CONNECTED' },
                    newBsm: false,
                    bose: false,
                    units: { distanceSelectable: true, temperatureSelectable: true },
                    ignition: true,
                    phone: {
                        bluetoothConnected: false,
                        carPlayConnected: false,
                        carPlaySettings: false,
                        androidAutoConnected: false,
                        androidAutoSettings: false
                    }
                },
                headUnit: {
                    carPlayAndroidAuto: false,
                    usbHubScheme: 0,
                    wirelessCarPlay: false,
                    navigationCard: false
                }
            });
            assert.deepEqual(result.raw, {
                vehicleType: 54,
                brand: 7,
                vehiclePic: 0,
                cmuType: -1,
                destinationCode: 3,
                canada: 0,
                mexico: 0,
                brazil: 0,
                dspMic: 0,
                micType: 0,
                roofType: 0,
                steeringWheel: 1,
                hudInstalled: 0,
                hudType: null,
                tsrStatus: 0,
                tsrMode: 0,
                cdDvdConfigStatus: 2,
                newBsm: 0,
                bose: 0,
                usbHubScheme: 0
            });
        });

        it('starts with the registry masks and no CarPlay or Android Auto', () => {
            assert.equal(result.derived.installed.VehicleStatus, 0x03000000);
            assert.equal(result.derived.installed.VehicleStatus2, 0);
            assert.ok(Object.values(result.derived.installed.items).every((fitted) => !fitted));
            assert.equal(result.derived.headUnit.carPlayAndroidAutoAvailable, false);
            assert.equal(result.derived.headUnit.wirelessCarPlayAvailable, false);
        });

        it('lists every field that took its start value', () => {
            const fields = tables.startValues.fields.map((field) => field.path);
            const dspKeys = ['dspMic', 'micType', 'roofType'];
            const rawKeys = tables.rawInputs.inputs.map((input) =>
                dspKeys.includes(input.key) ? `car.${input.key}` : `car.raw.${input.key}`
            );
            assert.deepEqual(new Set(result.defaulted), new Set([...fields, ...rawKeys]));
        });
    });

    it('agrees with the start values recorded in start-values.json', () => {
        const result = load({});
        const read = (path) =>
            path
                .split('.')
                .reduce((node, key) => (node === null ? node : node[key]), result.profile);
        for (const field of tables.startValues.fields) {
            assert.deepEqual(read(field.path), field.value, field.path);
        }
        for (const input of tables.rawInputs.inputs) {
            assert.equal(result.raw[input.key], input.default, input.key);
        }
    });

    it('does not take left-out fields from default.json', () => {
        // The user guide: with only a model the car still has no HUD, Bose or equipment.
        const result = load({ car: { model: 'J78A' } });
        assert.equal(result.profile.signals.hud.installed, false);
        assert.equal(result.profile.signals.bose, false);
        assert.deepEqual(result.profile.equipment, []);
        assert.ok(!result.defaulted.includes('car.model'));
        assert.ok(result.defaulted.includes('car.destination'));
    });

    it('takes left-out raw keys from the readable names, and the registry default otherwise', () => {
        const result = load({ car: { model: 'J12F', destination: 'CA' } });
        assert.equal(result.raw.brand, 8);
        assert.equal(result.raw.destinationCode, 2);
        assert.equal(result.raw.canada, 1);
        assert.equal(result.raw.cmuType, 3);
        assert.equal(result.raw.micType, 0);
        assert.ok(result.defaulted.includes('car.micType'));
        assert.ok(!result.defaulted.includes('car.raw.brand'));
    });

    it('lets a given raw key replace one expanded value', () => {
        const result = load({
            car: { model: 'J12A', roofType: 1, micType: 1 },
            signals: { bose: true }
        });
        assert.equal(result.raw.roofType, 1);
        assert.equal(result.derived.dsp.file, 'dsp_hoshiden_J12_Hard-Bose.xml');
        assert.equal(result.derived.dsp.row, 59);
    });

    it('uses the J72K tuning file for a J72A with vehicle picture 1', () => {
        const result = load({
            car: { model: 'J72A', micType: 1, raw: { vehiclePic: 1 } },
            signals: { bose: true }
        });
        assert.equal(result.derived.dsp.file, 'dsp_hoshiden_J72K-Bose.xml');
        assert.equal(result.derived.dsp.vehiclePicOverride, true);
        assert.equal(result.derived.model.name, 'J72A');
    });
});
