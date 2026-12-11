const { beforeEach, afterEach } = require('node:test');

const settings = require('../mmui/services/settings');
const navigationState = require('../mmui/state/navigationState');
const { loadTestVehicle } = require('./vehicle');
const coldStart = require('../mmui/services/coldStart');
const temperatureService = require('../mmui/services/temperatureService');
const mediaInputs = require('../mmui/services/mediaInputs');
const tuner = require('../mmui/services/tuner');
const discDrive = require('../mmui/services/discDrive');
const usbPorts = require('../mmui/services/usbPorts');
const clockOffset = require('../mmui/services/clockOffset');
const statusMenu = require('../mmui/services/statusMenu');
const audioSourceManager = require('../mmui/services/audioSourceManager');
const stitcherApp = require('../mmui/uia/stitcherApp');
const { DIALOG_OWNERS } = require('../mmui/uia/commonApp');

// Every test process that uses this module starts with the test vehicle (server/testing/vehicle.js),
// never with the profile selected by the user.
loadTestVehicle();

// The MMUI keeps its state in module singletons (settings, the back stack, dialog flags, timing
// configs). node --test runs each file in its own process, but the tests of one file share them.
// These are the plain objects a test may change; each is put back in place (same object, so
// every module that holds a reference sees the restored values).
function mutableObjects() {
    return [
        settings.currentSettings,
        coldStart.config,
        tuner.config,
        discDrive.config,
        usbPorts.config,
        stitcherApp.config,
        audioSourceManager.config,
        statusMenu.implemented,
        ...DIALOG_OWNERS.map((app) => app.dialogs)
    ];
}

function takeSnapshot() {
    return {
        objects: mutableObjects().map((object) => [object, structuredClone(object)]),
        goBackStack: structuredClone(navigationState.goBackStack)
    };
}

function restoreSnapshot(snapshot) {
    for (const [object, saved] of snapshot.objects) {
        for (const key of Object.keys(object)) {
            delete object[key];
        }
        Object.assign(object, saved);
    }
    loadTestVehicle();
    navigationState.goBackStack.splice(0, Infinity, ...snapshot.goBackStack);
    temperatureService.reset();
    mediaInputs.reset();
    statusMenu.reset();
    audioSourceManager.reset();
    tuner.reset();
    discDrive.reset();
    usbPorts.reset();
    clockOffset.reset();
}

// Call at the top of a test file or inside a describe(): every test of that scope starts from the
// state the scope started with, whatever the previous test changed, failed or not.
//
// Unless `stubSave: false`, settings.saveUserSettings is replaced by a counter, so handler tests
// neither write the (temporary, see settings.js) settings files nor depend on them; `fixture.saves`
// is the number of saves in the current test. The settings a test starts with are what the process
// started with: the table defaults, as no test process reads the files of server/data.
function useCleanState({ stubSave = true } = {}) {
    const fixture = { saves: 0 };
    let snapshot;
    let originalSave;
    beforeEach(() => {
        snapshot = takeSnapshot();
        fixture.saves = 0;
        if (stubSave) {
            originalSave = settings.saveUserSettings;
            settings.saveUserSettings = () => {
                fixture.saves += 1;
            };
        }
    });
    afterEach(() => {
        if (stubSave) {
            settings.saveUserSettings = originalSave;
        }
        restoreSnapshot(snapshot);
    });
    return fixture;
}

// Replaces the back stack with the given [uiaId, ctxtId] screens, bottom first.
function setBackStack(...screens) {
    navigationState.goBackStack.splice(
        0,
        Infinity,
        ...screens.map(([uiaId, ctxtId], i) => ({ uiaId, ctxtId, contextSeq: i + 1 }))
    );
}

// The ctxtIds of the back stack, bottom first.
function backStack() {
    return navigationState.goBackStack.map((entry) => entry.ctxtId);
}

// The same as "uiaId/ctxtId", for tests that cross applications.
function backStackPaths() {
    return navigationState.goBackStack.map((entry) => `${entry.uiaId}/${entry.ctxtId}`);
}

module.exports = { useCleanState, setBackStack, backStack, backStackPaths };
