const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const dispatcher = require('./dispatcher');
const settings = require('./services/settings');
const { createSettings } = require('./services/settingsStore');
const { TABLE, check } = require('./services/settingsTable');
const unitRestart = require('./services/unitRestart');
const coldStart = require('./services/coldStart');
const navigationState = require('./state/navigationState');
const systemApp = require('./uia/systemApp');
const { DIALOG_OWNERS } = require('./uia/commonApp');
const { withProfile } = require('../testing/vehicle');
const { createMockWs, contextPaths, msgIds } = require('../testing/mockWs');
const { useCleanState, setBackStack, backStackPaths } = require('../testing/state');
const { useMockTimers } = require('../testing/timers');

// Every reset of the settings, driven the way the GUI drives it: the events go through the real
// dispatcher (the Reset row, the confirmation, Yes or No), the timers of the progress screens run, and
// what is checked is the whole result: the keys of the group are the defaults, no other key moved, the
// emulator state is untouched, the files hold what a restart would read, the GUI is told the defaults,
// and no dialog is left open. Analysis 33 (fw-74.00.324A/analysis/33-reset-audit.md) lists them all.

const current = settings.currentSettings;
const DEFAULTS = settings.DEFAULT_SETTINGS;

// ---- values that differ from the defaults ----

const TEXT_VALUES = {
    keyboardLanguage: 'LANGS_KB_US_ENGLISH',
    languageId: 'LANGS_DE_GERMAN',
    doorLockAT6Mode: 'AT6_On'
};

const STATE_VALUES = {
    lastAudioSources: ['cd', 'usbaudio', 'fmradio'],
    fmFreq: 99.5,
    amFreq: 1000,
    radioBand: 'AM',
    amAutoMemory: [600, 900],
    cdDisc: 'audioCd',
    usbSockets: { A: true, B: true }
};

// A valid value of the row that is not its default.
function otherValue(row) {
    if (Object.hasOwn(STATE_VALUES, row.key)) {
        return structuredClone(STATE_VALUES[row.key]);
    }
    if (Object.hasOwn(TEXT_VALUES, row.key)) {
        return TEXT_VALUES[row.key];
    }
    const { kind } = row;
    const candidates =
        kind.type === 'enum'
            ? kind.values
            : [kind.min, kind.max, Math.round((kind.min + kind.max) / 2)];
    const is = (list, candidate) =>
        list.some((v) => JSON.stringify(v) === JSON.stringify(candidate));
    // Not the default, and if the row has reset variants not their values either (when it has a choice).
    const variants = Object.values(row.reset || {});
    const value =
        candidates.find((c) => !is([row.default, ...variants], c)) ??
        candidates.find((c) => !is([row.default], c));
    assert.notEqual(value, undefined, `no other value for ${row.key}`);
    assert.notEqual(check(row, value), undefined, `${row.key}: ${value} is not valid`);
    return value;
}

// Every key of the table gets a value that is not its default; returns a copy of what was set.
function setAllToOtherValues() {
    for (const row of TABLE) {
        current[row.key] = otherValue(row);
    }
    return structuredClone(current);
}

// ---- what the GUI shows after a reset ----

// The last value of a message: the payload's `field` (evData by default).
function lastPayload(ws, msgId) {
    const found = ws.messages.filter((m) => m.msgType === 'msg' && m.msgId === msgId).at(-1);
    assert.ok(found, `${msgId} was not sent; sent: ${msgIds(ws).join(', ')}`);
    return found.params.payload;
}

function assertShows(ws, shown) {
    for (const [msgId, expected, field = 'evData'] of shown) {
        assert.deepEqual(lastPayload(ws, msgId)[field], expected, msgId);
    }
}

// What each screen of the settings shows for the defaults (the messages the applications send).
const d = (key) => DEFAULTS[key];
const SHOWN = {
    display: [
        ['DayNightMode', d('displayDayNightMode'), 'dayNightSetting'],
        ['Brightness', d('displayBrightness'), 'brightnessSetting'],
        ['Contrast', d('displayContrast'), 'ContrastSetting']
    ],
    hud: [
        ['HUDHeight', d('hudHeight')],
        ['HUDBrightnessControl', d('hudBrightnessControl')],
        ['HUDBrightness', d('hudBrightness')],
        ['HUDCalibration', d('hudCalibration')],
        ['GetHUDRotation', 'Level_Default'],
        ['HUDNavigation', d('hudNavigation')],
        ['HUDDisplay', d('hudDisplay')],
        ['GetHUDStreet', d('hudStreetInformation')],
        ['GetHUDNavigation', d('hudNavigationScreen')]
    ],
    hudDisplayInfo: [
        ['HUDNavigation', d('hudNavigation')],
        ['GetHUDStreet', d('hudStreetInformation')],
        ['GetHUDNavigation', d('hudNavigationScreen')]
    ],
    sli: [
        ['GetSLC', d('speedLimitCaution')],
        ['GetCautionSpeed', d('cautionSpeed')],
        ['GetSLS_HUD', d('speedLimitHud')],
        ['GetSLS_Center', d('speedLimitCenter')]
    ],
    turn: [
        ['Get3FlashTurnSignal', d('threeFlashTurnSignal')],
        ['GetTurnSignalIndicatorVolume', d('turnSignalIndicatorVolume')]
    ],
    lighting: [
        ['GetILB', d('lightingInteriorBrightness')],
        ['GetInteriorLightTimeoutDoorOpen', d('lightingInteriorTimeoutDoorOpen')],
        ['GetInteriorLightTimeoutDoorClosed', d('lightingInteriorTimeoutDoorClosed')],
        ['GetHBC', d('lightingHighBeamControl')],
        ['GetAFS', d('lightingAfs')],
        ['GetHeadlightOnWarning', d('lightingHeadlightOnWarning')],
        ['GetHeadlightOffTimer', d('lightingHeadlightOffTimer')],
        ['GetCHLT', d('lightingComingHome')],
        ['GetLHL', d('lightingLeavingHome')],
        ['GetDRL', d('lightingDaytimeRunningLights')],
        ['GetAutoHeadlightSensitivity', d('lightingAutoHeadlightSensitivity')]
    ],
    doorLock: [
        ['GetAutoDoorLockAT6', d('doorLockAT6Mode')],
        ['GetKeylessLockBeepVol', d('keylessLockBeepVol')],
        ['GetAutoRelockTimer', d('doorRelockTimer')],
        ['GetUnlockMode', d('unlockMode')],
        ['GetWalkAwayLock', d('walkAwayLock')],
        ['GetHandsFreeLiftgate', d('handsFreeLiftgate')]
    ],
    drss: [
        ['GetDRSS', d('drssMode')],
        ['GetDRSSDistance', d('drssDistance')]
    ],
    sbs: [
        ['GetSBS', d('sbsMode')],
        ['GetSBSDistance', 'SBS_Distance_Short'],
        ['GetSBSBuzzerVolume', d('sbsBuzzerVolume')],
        ['GetSCBS', d('scbsMode')]
    ],
    sbsJ36Ipm: [
        // The J36 IPM reset values (EC 87).
        ['GetSBS', d('sbsMode')],
        ['GetSBS_SCBS_DistanceJ36IPM', 'SCBSDistance_Middle'],
        ['GetSBSBuzzerVolume', 'SBS_Vol_Big'],
        ['GetSBS_SCBS_J36IPM', 'SCBS_On'],
        ['GetSCBS', 'SCBS_On']
    ],
    fow: [
        ['GetFOW', d('fowMode')],
        ['GetFOWDistance', d('fowDistance')],
        ['GetFOWBuzzerVolume', d('fowBuzzerVolume')]
    ],
    ldws: [
        ['GetLDWSTiming', d('ldwsTiming')],
        ['GetLDWSWarning', d('ldwsWarning')],
        ['GetBuzzerSetting', d('ldwsSound')],
        ['GetLDWSBuzzerVolume', d('ldwsSoundVolume')],
        ['GetLASIntervention', d('lasIntervention')],
        ['GetLASAlert', d('lasAlert')]
    ]
};

// ---- what the files hold ----

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// The two files, and a store started from them (what the next start of the server would read).
function assertPersisted(expectedUser, expectedState) {
    assert.deepEqual(readJson(settings.USER_SETTINGS_FILE), expectedUser, 'user settings file');
    assert.deepEqual(readJson(settings.STATE_FILE), expectedState, 'emulator state file');
    const reloaded = createSettings({
        userFile: settings.USER_SETTINGS_FILE,
        stateFile: settings.STATE_FILE
    });
    assert.deepEqual(reloaded.currentSettings, current, 'a store read from the files');
    assert.equal(reloaded.currentLanguageId, settings.currentLanguageId, 'language after reload');
}

const stateOf = (values) =>
    Object.fromEntries(TABLE.filter((r) => r.scope === 'state').map((r) => [r.key, values[r.key]]));

// The user values of `values` that differ from the defaults, as the user file holds them.
function expectedUserFile(values) {
    return Object.fromEntries(
        TABLE.filter(
            (row) =>
                row.scope === 'user' &&
                JSON.stringify(values[row.key]) !== JSON.stringify(row.default)
        ).map((row) => [row.key, values[row.key]])
    );
}

// ---- the dialogs ----

function assertNoDialogOpen() {
    for (const app of DIALOG_OWNERS) {
        for (const [flag, value] of Object.entries(app.dialogs)) {
            assert.ok(!value, `${app.uiaId}.${flag} is still set`);
        }
    }
}

const yes = (ws) => dispatcher(ws, 'common', 'Global.Yes');
const no = (ws) => dispatcher(ws, 'common', 'Global.No');

// ---- the resets of the settings groups (R2 and R4) ----
//
// `open` is what the GUI sends to ask for the reset; `dialog` the context that asks; `stack` the screens
// below it; `after` the stack once the reset is done; `ticks` the progress timer of the app (ms).
const GROUP_RESETS = [
    {
        name: 'Display > Reset (R2)',
        group: 'display',
        open: ['syssettings', 'DisplaySettingsResetConf'],
        dialog: 'syssettings/DisplaySettingsReset',
        stack: [['syssettings', 'DisplayTab']],
        shown: SHOWN.display
    },
    {
        name: 'HUD > Reset (R4)',
        group: 'hud',
        open: ['vehsettings', 'GoHUDReset'],
        dialog: 'vehsettings/HUDReset',
        stack: [
            ['vehsettings', 'VehicleTab'],
            ['vehsettings', 'HUD']
        ],
        shown: SHOWN.hud
    },
    {
        name: 'HUD > Display information > Reset (R4)',
        group: 'hudDisplayInfo',
        open: ['vehsettings', 'SelectDisplayReset'],
        dialog: 'vehsettings/HUDDisplayInfoReset',
        stack: [
            ['vehsettings', 'VehicleTab'],
            ['vehsettings', 'HUDDisplayInfo']
        ],
        shown: SHOWN.hudDisplayInfo
    },
    {
        name: 'Speed Limit / TSR > Reset (R4)',
        group: 'sli',
        open: ['vehsettings', 'SelectSPIReset'],
        dialog: 'vehsettings/SLIReset',
        stack: [['vehsettings', 'SafetyTab']],
        ticks: 800,
        shown: SHOWN.sli
    },
    {
        name: 'Turn Signal > Reset (R4)',
        group: 'turn',
        open: ['vehsettings', 'GoTurnReset'],
        dialog: 'vehsettings/TurnReset',
        stack: [
            ['vehsettings', 'VehicleTab'],
            ['vehsettings', 'TurnSettings']
        ],
        shown: SHOWN.turn
    },
    {
        name: 'Lighting > Reset (R4)',
        group: 'lighting',
        open: ['vehsettings', 'GoLightingReset'],
        dialog: 'vehsettings/LightingReset',
        stack: [
            ['vehsettings', 'VehicleTab'],
            ['vehsettings', 'Lighting']
        ],
        shown: SHOWN.lighting
    },
    {
        name: 'Door Lock > Reset (R4)',
        group: 'doorLock',
        open: ['vehsettings', 'GoDoorLockReset'],
        dialog: 'vehsettings/DoorLockReset',
        stack: [
            ['vehsettings', 'VehicleTab'],
            ['vehsettings', 'DoorLock']
        ],
        shown: SHOWN.doorLock
    },
    {
        name: 'DRSS > Reset (R4)',
        group: 'drss',
        open: ['vehsettings', 'GoDRSSReset'],
        dialog: 'vehsettings/DRSSReset',
        stack: [
            ['vehsettings', 'SafetyTab'],
            ['vehsettings', 'DRSS']
        ],
        shown: SHOWN.drss
    },
    {
        name: 'SBS > Reset (R4), a car without the J36 IPM variant',
        group: 'sbs',
        open: ['vehsettings', 'GoSBSReset'],
        dialog: 'vehsettings/SBSReset',
        stack: [
            ['vehsettings', 'SafetyTab'],
            ['vehsettings', 'SBS']
        ],
        profile: { equipment: { add: ['SCBS'], remove: ['SCBS_J36IPM'] } },
        shown: SHOWN.sbs
    },
    {
        name: 'SBS/SCBS > Reset (R4), a car without the J36 IPM variant',
        group: 'sbs',
        open: ['vehsettings', 'GoSBS_SCBSReset'],
        dialog: 'vehsettings/SBSReset',
        stack: [
            ['vehsettings', 'SafetyTab'],
            ['vehsettings', 'SBS_SCBS']
        ],
        profile: { equipment: { add: ['SCBS'], remove: ['SCBS_J36IPM'] } },
        shown: SHOWN.sbs
    },
    {
        name: 'SBS/SCBS J36 IPM > Reset (R4)',
        group: 'sbs',
        variant: 'j36ipm',
        open: ['vehsettings', 'GoSBS_SCBS_J36IPMReset'],
        dialog: 'vehsettings/SBS_SCBSReset_J36IPM',
        stack: [
            ['vehsettings', 'SafetyTab'],
            ['vehsettings', 'SBS_SCBS_J36IPM']
        ],
        // The progress screen ends on the Safety tab (its own stack handling).
        after: [['vehsettings', 'SafetyTab']],
        ticks: 800,
        shown: SHOWN.sbsJ36Ipm
    },
    {
        name: 'FOW > Reset (R4)',
        group: 'fow',
        open: ['vehsettings', 'ResetFOWSettings'],
        dialog: 'vehsettings/FOWReset',
        stack: [
            ['vehsettings', 'SafetyTab'],
            ['vehsettings', 'FOW']
        ],
        shown: SHOWN.fow
    },
    {
        name: 'LDWS > Reset (R4)',
        group: 'ldws',
        open: ['vehsettings', 'GoLDWSReset'],
        dialog: 'vehsettings/LDWSReset',
        stack: [
            ['vehsettings', 'SafetyTab'],
            ['vehsettings', 'LDWS']
        ],
        shown: SHOWN.ldws
    },
    {
        name: 'LAS > Reset (R4), the same group as LDWS',
        group: 'ldws',
        open: ['vehsettings', 'GoLASReset'],
        dialog: 'vehsettings/LASReset',
        stack: [
            ['vehsettings', 'SafetyTab'],
            ['vehsettings', 'LAS']
        ],
        after: [['vehsettings', 'SafetyTab']],
        ticks: 800,
        shown: SHOWN.ldws
    }
];

describe('every settings reset, from the GUI event to the file', () => {
    useCleanState({ stubSave: false });
    before(() => {
        coldStart.config.bootDelayMs = 0;
    });

    for (const spec of GROUP_RESETS) {
        const expectedGroup = TABLE.filter(
            (row) => row.scope === 'user' && row.groups.includes(spec.group)
        ).map((row) => [
            row.key,
            row.reset && spec.variant && Object.hasOwn(row.reset, spec.variant)
                ? row.reset[spec.variant]
                : row.default
        ]);

        describe(spec.name, () => {
            function start(t) {
                if (spec.profile) {
                    withProfile(spec.profile);
                }
                const timers = useMockTimers(t);
                const before = setAllToOtherValues();
                setBackStack(...spec.stack);
                const ws = createMockWs();
                dispatcher(ws, ...spec.open);
                return { timers, before, ws };
            }

            it('asks first, and Yes returns exactly the keys of the group to their defaults', (t) => {
                const { timers, before, ws } = start(t);
                assert.equal(contextPaths(ws).at(-1), spec.dialog, 'the confirmation is shown');
                assert.deepEqual(current, before, 'asking changes nothing');

                yes(ws);
                if (spec.ticks) {
                    timers.tick(spec.ticks);
                }

                // The keys of the group: the defaults (of the variant, where the firmware has one).
                for (const [key, value] of expectedGroup) {
                    assert.deepEqual(current[key], value, key);
                }
                // Every other key, the user's and the emulator's, is as it was.
                const group = new Set(expectedGroup.map(([key]) => key));
                for (const key of Object.keys(before)) {
                    if (!group.has(key)) {
                        assert.deepEqual(current[key], before[key], `${key} is outside the group`);
                    }
                }
                assert.deepEqual(Object.keys(current).sort(), Object.keys(before).sort());

                // The files hold the groups' defaults as "absent" and the rest as the user set it.
                // (a key at its default is not stored).
                assertPersisted(expectedUserFile(current), stateOf(before));
                for (const key of group) {
                    const row = TABLE.find((r) => r.key === key);
                    const stored = readJson(settings.USER_SETTINGS_FILE);
                    assert.equal(
                        Object.hasOwn(stored, key),
                        JSON.stringify(current[key]) !== JSON.stringify(row.default),
                        `${key} in the user file`
                    );
                }

                // The screen is told the defaults, then shows the screen below the dialog.
                assertShows(ws, spec.shown);
                assertNoDialogOpen();
                assert.deepEqual(
                    backStackPaths(),
                    (spec.after || spec.stack).map(([uiaId, ctxtId]) => `${uiaId}/${ctxtId}`)
                );
                const last = contextPaths(ws).at(-1);
                assert.equal(last, backStackPaths().at(-1), 'the screen below is shown again');
            });

            it('No leaves everything as it was and closes the dialog', (t) => {
                const { before, ws } = start(t);
                no(ws);
                assert.deepEqual(current, before);
                assertNoDialogOpen();
                assert.deepEqual(
                    backStackPaths(),
                    spec.stack.map(([uiaId, ctxtId]) => `${uiaId}/${ctxtId}`)
                );
            });

            it('Back closes the dialog, and a later Yes of another dialog is not taken by it', (t) => {
                const { before, ws } = start(t);
                dispatcher(ws, 'common', 'Global.GoBack');
                assertNoDialogOpen();
                assert.deepEqual(current, before);
                // A Yes with no dialog open resets nothing.
                yes(ws);
                assert.deepEqual(current, before);
            });
        });
    }
});

describe('Settings > Communication > Reset (R3)', () => {
    useCleanState({ stubSave: false });

    it('is not emulated: the emulator has no communication settings, so nothing changes', () => {
        const before = setAllToOtherValues();
        const ws = createMockWs();
        dispatcher(ws, 'syssettings', 'ResetComSettingsConf');
        assert.deepEqual(ws.messages, []);
        assert.deepEqual(current, before);
        assertNoDialogOpen();
    });
});

describe('Scheduled Maintenance, Tire Rotation and Oil Change > Reset', () => {
    useCleanState({ stubSave: false });

    for (const [select, detail] of [
        ['SelectScheduledMaintenance', 'ScheduledMaintenanceDetail'],
        ['SelectTireRotation', 'TireRotationDetail'],
        ['SelectOilChange', 'OilChangeDetail']
    ]) {
        it(`${detail}: the vehicle counter starts again, no setting is written`, () => {
            const before = setAllToOtherValues();
            setBackStack();
            const ws = createMockWs();
            dispatcher(ws, 'schedmaint', select);
            dispatcher(ws, 'schedmaint', 'SelectReset');
            assert.equal(contextPaths(ws).at(-1), 'schedmaint/ConfirmReset');
            yes(ws);
            assert.deepEqual(current, before);
            assert.equal(contextPaths(ws).at(-1), `schedmaint/${detail}`);
            assertNoDialogOpen();
            assert.deepEqual(backStackPaths(), [`schedmaint/${detail}`]);
        });
    }
});

describe('Eco Energy > Reset', () => {
    useCleanState({ stubSave: false });

    it('confirms, reports success and writes no setting (the figures are not stored)', () => {
        const before = setAllToOtherValues();
        setBackStack(['ecoenergy', 'ControlStatus']);
        const ws = createMockWs();
        dispatcher(ws, 'ecoenergy', 'ResetConfirm');
        assert.equal(contextPaths(ws).at(-1), 'ecoenergy/ResetConfirm');
        dispatcher(ws, 'ecoenergy', 'SelectReset');
        assert.ok(msgIds(ws).includes('ResetSuccess'));
        assert.deepEqual(current, before);
    });
});

// ---- the factory reset (R1) ----

describe('Settings > System > Restore All Factory Settings (R1)', () => {
    useCleanState({ stubSave: false });
    before(() => {
        coldStart.config.bootDelayMs = 0;
    });

    function startFactoryReset(t) {
        const timers = useMockTimers(t);
        const before = setAllToOtherValues();
        setBackStack(['syssettings', 'SystemTab']);
        const restarts = [];
        t.after(unitRestart.onRestart((reason) => restarts.push(reason)));
        const ws = createMockWs();
        dispatcher(ws, 'syssettings', 'SelectFactoryReset');
        return { timers, before, restarts, ws };
    }

    it('returns every user setting to its default, keeps the emulator state, stores {}, restarts', (t) => {
        const { timers, before, restarts, ws } = startFactoryReset(t);
        assert.equal(contextPaths(ws).at(-1), 'syssettings/FactoryResetConfirm');
        assert.equal(settings.currentLanguageId, 'LANGS_DE_GERMAN');

        yes(ws);
        assert.equal(contextPaths(ws).at(-1), 'syssettings/FactoryResetProgress');
        assert.deepEqual(current, before, 'nothing is reset while the progress screen shows');
        timers.tick(2000);
        assert.equal(contextPaths(ws).at(-1), 'system/IdleStandby');
        assert.deepEqual(restarts, []);
        timers.tick(2000);
        assert.deepEqual(restarts, ['factory reset']);

        // Every user key is its default; the language is absent (the vehicle's region decides).
        for (const row of TABLE.filter((r) => r.scope === 'user')) {
            if (row.fromVehicle) {
                assert.equal(Object.hasOwn(current, row.key), false, `${row.key} is not chosen`);
            } else {
                assert.deepEqual(current[row.key], row.default, row.key);
            }
        }
        assert.equal(settings.currentLanguageId, 'LANGS_UK_ENGLISH');
        // The emulator state is untouched (EC 88).
        for (const [key, value] of Object.entries(stateOf(before))) {
            assert.deepEqual(current[key], value, `${key} is emulator state`);
        }
        // The user file is empty, the state file holds the state, a restart reads the same.
        assertPersisted({}, stateOf(before));
        assertNoDialogOpen();
        assert.deepEqual(backStackPaths(), []);
    });

    it('No closes the question and changes nothing', (t) => {
        const { before, restarts, ws } = startFactoryReset(t);
        no(ws);
        assert.deepEqual(current, before);
        assert.deepEqual(restarts, []);
        assertNoDialogOpen();
        assert.deepEqual(backStackPaths(), ['syssettings/SystemTab']);
    });

    it('Back closes the question, a later Yes does not start the reset', (t) => {
        const { timers, before, restarts, ws } = startFactoryReset(t);
        dispatcher(ws, 'common', 'Global.GoBack');
        assertNoDialogOpen();
        yes(ws);
        timers.tick(2000);
        timers.tick(2000);
        assert.deepEqual(current, before);
        assert.deepEqual(restarts, []);
    });

    it('the GUI that boots after the restart is told the factory values everywhere', (t) => {
        const { timers, restarts } = startFactoryReset(t);
        const ws = createMockWs();
        yes(ws);
        timers.tick(2000);
        timers.tick(2000);
        assert.deepEqual(restarts, ['factory reset']);

        // What the restarted GUI asks first: the start-up settings (Global.GetStartupSettings).
        const gui = createMockWs();
        dispatcher(gui, 'common', 'Global.GetStartupSettings');
        timers.tick(60000);
        systemApp.cancelColdStart(gui);
        assertShows(gui, [
            ['KeyboardLanguage', 'LANGS_KB_UK_ENGLISH', 'keyboardLanguage'],
            ['TimeFormat', 'hrs24', 'timeFormat'],
            ['Temperature', 'Celsius', 'temperatureUnits'],
            ['Distance', 'Kilometers', 'distanceUnits'],
            ['GPSSync', 'On', 'enableGpsSync'],
            ['TimeZone', 34, 'timeZone'],
            ['DayLightSavingsTime', 'Off', 'dst'],
            ['BassSetting', 0, 'audioBass'],
            ['BeepSettings', true, 'enableBeepOnOff'],
            ...SHOWN.display,
            ...SHOWN.hud,
            ...SHOWN.turn,
            ...SHOWN.lighting,
            ...SHOWN.doorLock,
            ...SHOWN.drss,
            ...SHOWN.fow,
            ...SHOWN.ldws,
            ...SHOWN.sli
        ]);
        const language = lastPayload(gui, 'LanguageSupported').languageName.languageID;
        assert.equal(language, 'LANGS_UK_ENGLISH');
        // Bluetooth is on and the Wi-Fi is off, as the registry defaults give.
        const bluetooth = createMockWs();
        dispatcher(bluetooth, 'syssettings', 'SelectBluetooth');
        assert.equal(lastPayload(bluetooth, 'BTStatusAndList').pairedDeviceList.status, 1);
        const wifi = createMockWs();
        dispatcher(wifi, 'syssettings', 'SelectNetworkManagement');
        assert.equal(lastPayload(wifi, 'WifiStatus').onOffState, 0);
        // The maintenance screens show the defaults too.
        const maintenance = createMockWs();
        dispatcher(maintenance, 'schedmaint', 'SelectScheduledMaintenance');
        assertShows(maintenance, [
            ['SchedMaintSetting', 'Off', 'schedmaintsetting'],
            ['TireRotationSetting', 'Off', 'tirerotationsetting'],
            ['OilMaintSetting', 'Off', 'oilmaintsetting']
        ]);
        assert.ok(navigationState.goBackStack);
    });
});
