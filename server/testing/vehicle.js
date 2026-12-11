const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const vehicleState = require('../mmui/services/vehicleState');
const tables = require('../vehicle/tables');

// The cars of the tests. A test never reads the owner's selected profile or the jci/ tree: the vehicle
// comes from a profile object built here, and the region from a one-file firmware tree in the
// temporary directory (the region belongs to the firmware image, see docs/vehicle-configuration.md).

// The car the MMUI tests start from: a J78A for Europe with a colour windshield HUD, Bose, a navigation
// card, the wired CarPlay hub and one or more items of every equipment source, so that most GUI
// branches can be reached. Its door lock is the 6-speed automatic one and its blind spot monitor the
// newer kind with TSR mode TSR_New, the values the tests had before the profiles existed.
const TEST_PROFILE = {
    name: 'test-car',
    car: { model: 'J78A', destination: 'EU', micType: 1 },
    equipment: [
        'AHBC',
        'AutoDoorLockAT6',
        'AutoDoorRelock',
        'AutoWiper',
        'BSM',
        'BuzzerAnswerback',
        'CHLT',
        'DA',
        'HeadlightAutoSensitivity',
        'HeadlightON',
        'LAS',
        'LHL',
        'LightTimeoutDoorClosed',
        'LightTimeoutDoorOpen',
        'ParkingSensor',
        'SCBS_J36IPM',
        'SpeedAlarm',
        'ThreeFlash',
        'TurnSignalVolume',
        'TVM',
        'WalkAway'
    ],
    signals: {
        hud: { installed: true, type: 'WHUD_color' },
        tsr: { status: 'TSR_Enabled', mode: 'TSR_New' },
        cdDvdUnit: { dvdConfigStatus: 'DVD_NOT_EQUIPPED' },
        newBsm: true,
        bose: true,
        ignition: true
    },
    headUnit: { carPlayAndroidAuto: true, wirelessCarPlay: false, navigationCard: true }
};

let jciDir = null;

// A firmware tree that holds only what the loader reads: the Region node of an EU image and the names
// of the audio tuning files (empty files: the loader only checks that the chosen file exists).
function fixtureJciDir() {
    if (!jciDir) {
        jciDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mzd-emu-test-jci-'));
        const folder = path.join(jciDir, 'settings', 'configurations');
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(
            path.join(folder, 'maz_cmu-root.xml'),
            '<Registry><Node key="Region" data="S16" value="1"/></Registry>'
        );
        fs.mkdirSync(path.join(jciDir, 'dsp'));
        for (const entry of tables.dsp.files) {
            fs.writeFileSync(path.join(jciDir, 'dsp', entry.file), '');
        }
        process.on('exit', () => fs.rmSync(jciDir, { recursive: true, force: true }));
    }
    return jciDir;
}

const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

// `base` with `changes` merged in: objects merge key by key, anything else (a list, a value) replaces,
// and `undefined` removes the key.
function merge(base, changes) {
    const result = { ...base };
    for (const [key, value] of Object.entries(changes)) {
        if (value === undefined) {
            delete result[key];
        } else {
            result[key] =
                isPlain(value) && isPlain(result[key]) ? merge(result[key], value) : value;
        }
    }
    return result;
}

// A copy of the test profile with the given changes (see merge). `equipment` may also be
// { add: [items], remove: [items] }, a change of the test car's list.
function testProfile(changes = {}) {
    const profile = merge(structuredClone(TEST_PROFILE), structuredClone(changes));
    const { add = [], remove = [] } = isPlain(changes.equipment) ? changes.equipment : {};
    if (isPlain(changes.equipment)) {
        profile.equipment = [...TEST_PROFILE.equipment, ...add].filter((i) => !remove.includes(i));
    }
    return profile;
}

// Makes `profile` (default: the test profile) the current vehicle of this process.
function loadTestVehicle(profile = TEST_PROFILE) {
    return vehicleState.loadValue(structuredClone(profile), {
        jciDir: fixtureJciDir(),
        label: 'test profile'
    });
}

// The test car with `changes` (see merge) as the current vehicle, for example
// withProfile({ signals: { hud: { type: null } }, headUnit: { usbHubScheme: 2, carPlayAndroidAuto: undefined } }).
// useCleanState() puts the test car back after the test.
function withProfile(changes) {
    return loadTestVehicle(testProfile(changes));
}

module.exports = { TEST_PROFILE, testProfile, loadTestVehicle, withProfile, fixtureJciDir };
