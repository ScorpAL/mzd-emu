const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const vehicleState = require('./vehicleState');
const { VehicleProfileError } = require('../../vehicle');
const { TEST_PROFILE, withProfile, fixtureJciDir } = require('../../testing/vehicle');
const { useCleanState } = require('../../testing/state');
const { captureLogs } = require('../../testing/logs');

const flagValue = (name) =>
    vehicleState.current().flags.find((flag) => flag.message === name).value;

describe('vehicleState', () => {
    useCleanState();

    describe('load', () => {
        let dir;

        beforeEach(() => {
            dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mzd-vehicle-state-'));
        });
        afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

        function load(name, profile) {
            if (profile) {
                fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(profile));
            }
            return vehicleState.load({ name, profilesDir: dir, jciDir: fixtureJciDir() });
        }

        it('loads the named profile and exposes it with what the firmware derives', () => {
            const vehicle = load('car', TEST_PROFILE);
            assert.equal(vehicle.derived.region.guiString, 'Region_Europe');
            assert.equal(vehicle.derived.model.guiString, 'SETTINGS_VehicleModelType_J78A');
            assert.equal(vehicle.derived.destination.guiString, 'SETTINGS_Destination_EU');
            assert.equal(vehicle.derived.dsp.file, 'dsp_hoshiden_J78-Bose.xml');
            assert.equal(vehicle.profile.signals.hud.type, 'WHUD_color');
            assert.equal(vehicle.derived.installed.items.AutoDoorLockAT6, true);
            assert.equal(vehicleState.current(), vehicle);
        });

        it('logs the start-up summary and the warnings', (t) => {
            const logs = captureLogs(t, 'info');
            load('car', {
                ...TEST_PROFILE,
                signals: { hud: { installed: false, type: 'WHUD_color' } }
            });
            assert.ok(
                logs.find({
                    scope: 'vehicle',
                    level: 'info',
                    message: 'region: Region_Europe (read from jci/)'
                })
            );
            assert.ok(logs.find({ scope: 'vehicle', level: 'info', message: 'model: J78A' }));
            assert.ok(
                logs.find({ scope: 'vehicle', level: 'warn', message: /signals\.hud\.type is/ })
            );
        });

        it('fails with every error at once and keeps the previous vehicle', () => {
            const bad = {
                car: { model: 'J99X', destination: 'XX' },
                signals: { hud: { installed: 5 } }
            };
            assert.throws(
                () => load('bad', bad),
                (error) => {
                    assert.ok(error instanceof VehicleProfileError);
                    for (const field of ['car.model', 'car.destination', 'signals.hud.installed']) {
                        assert.ok(error.message.includes(field), error.message);
                    }
                    return true;
                }
            );
            assert.equal(vehicleState.current().derived.model.name, 'J78A');
        });

        it('fails with a clear message for a missing profile', () => {
            assert.throws(() => load('nope'), /profiles\/nope\.json: profile not found/);
        });

        it('takes the firmware start values for everything a profile leaves out', () => {
            const { profile, derived } = load('empty', {});
            assert.equal(derived.model.name, 'J36');
            assert.equal(derived.destination.guiString, 'SETTINGS_Destination_EU');
            assert.deepEqual(profile.signals.hud, { installed: false, type: null });
            assert.equal(profile.signals.tsr.status, 'TSR_Disabled');
            assert.equal(profile.signals.ignition, true);
            assert.equal(derived.headUnit.carPlayAndroidAutoAvailable, false);
            assert.equal(derived.installed.items.TVM, false);
        });
    });

    it('current() fails clearly when no vehicle was loaded', () => {
        const file = require.resolve('./vehicleState');
        const saved = require.cache[file];
        delete require.cache[file];
        try {
            assert.throws(() => require('./vehicleState').current(), /vehicle state is not loaded/);
        } finally {
            require.cache[file] = saved;
        }
    });

    describe('values for the GUI', () => {
        it('flags: one message per firmware flag, units in syssettings, the rest in vehsettings', () => {
            const flags = vehicleState.current().flags;
            const uiaId = (name) => flags.find((flag) => flag.message === name).uiaId;
            assert.equal(uiaId('DistanceUnit_Installed'), 'syssettings');
            assert.equal(uiaId('TemperatureUnit_Installed'), 'syssettings');
            assert.equal(uiaId('Hud_Installed'), 'vehsettings');
            assert.equal(flagValue('TVM_Installed'), 1);
            assert.equal(flagValue('HBC_Installed'), 0);
        });

        it('SCBS_Installed is the ICA type code of the variant: 4 J36IPM, 2 plain, 0 neither', () => {
            assert.equal(flagValue('SCBS_Installed'), 4);
            withProfile({ equipment: { add: ['SCBS'], remove: ['SCBS_J36IPM'] } });
            assert.equal(flagValue('SCBS_Installed'), 2);
            withProfile({ equipment: { remove: ['SCBS_J36IPM'] } });
            assert.equal(flagValue('SCBS_Installed'), 0);
        });

        it('the unit flags and Hud_Installed follow the signals', () => {
            withProfile({
                signals: { hud: { installed: false }, units: { distanceSelectable: false } }
            });
            assert.equal(flagValue('DistanceUnit_Installed'), 0);
            assert.equal(flagValue('Hud_Installed'), 0);
            assert.equal(flagValue('TemperatureUnit_Installed'), 1);
        });

        it('TSR mode 0 reaches the GUI as the firmware sends it, the others by name', () => {
            withProfile({ signals: { tsr: { mode: 'TSR_Default' } } });
            assert.equal(vehicleState.current().derived.tsrModeForGui, 'UNKNOWN UIA_TSR_Mode');
            withProfile({ signals: { tsr: { mode: 'TSR_Euro_NCAP' } } });
            assert.equal(vehicleState.current().derived.tsrModeForGui, 'TSR_Euro_NCAP');
        });

        it('the StatusMenuVisible events follow the USB hub scheme (reference table)', () => {
            const expected = {
                0: { carplay: 'Hidden', androidauto: null },
                1: { carplay: 'Hidden', androidauto: 'Hidden' },
                2: { carplay: 'Hidden', androidauto: 'Hidden' },
                4: { carplay: 'Visible', androidauto: 'Visible' }
            };
            for (const [scheme, events] of Object.entries(expected)) {
                withProfile({
                    headUnit: { usbHubScheme: Number(scheme), carPlayAndroidAuto: undefined }
                });
                assert.deepEqual(
                    vehicleState.current().derived.headUnit.statusMenuVisible,
                    events,
                    scheme
                );
            }
        });

        it('wireless CarPlay needs the wcp hardware and scheme 4', () => {
            const available = () =>
                vehicleState.current().derived.headUnit.wirelessCarPlayAvailable;
            assert.equal(available(), false);
            withProfile({ headUnit: { wirelessCarPlay: true } });
            assert.equal(available(), true);
            withProfile({
                headUnit: { wirelessCarPlay: true, usbHubScheme: 1, carPlayAndroidAuto: undefined }
            });
            assert.equal(available(), false);
        });
    });
});
