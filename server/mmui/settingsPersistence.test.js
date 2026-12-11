const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const dispatcher = require('./dispatcher');
const settings = require('./services/settings');
const { createSettings } = require('./services/settingsStore');
const coldStart = require('./services/coldStart');
const clockOffset = require('./services/clockOffset');
const startup = require('./services/startup');
const tuner = require('./services/tuner');
const discDrive = require('./services/discDrive');
const usbPorts = require('./services/usbPorts');
const { GROUPS } = require('./services/settingsTable');
const systemApp = require('./uia/systemApp');
const fmradioApp = require('./uia/fmradioApp');
const amradioApp = require('./uia/amradioApp');
const { TABLE, otherValue, rowOf, sameValue } = require('../testing/settingValues');
const { withProfile } = require('../testing/vehicle');
const { createMockWs } = require('../testing/mockWs');
const { useCleanState, setBackStack } = require('../testing/state');
const { useMockTimers } = require('../testing/timers');

// Every value the user can change in the GUI, driven the way the GUI drives it (the events of the real
// GUI code, jci/gui/apps, through the real dispatcher) and checked end to end:
//
//   1. the setting holds the value;
//   2. the GUI that is loaded again (Global.GetStartupSettings, or the screen that is opened) is told it;
//   3. the file holds this key and nothing else (the user file for a user setting, the state file for
//      emulator state), and a start from the files gives the same settings;
//   4. the reset that the GUI offers for it (its group, else only the factory reset) puts the factory
//      default back, and the file no longer holds it.
//
// Analysis 33 and resets.test.js check the dialogs of the resets; this file checks that every key is
// reachable from the GUI and survives. The list of the keys is checked against the table at the end.

const current = settings.currentSettings;

// One GUI event: [uiaId, eventId, params].
const evData = (uiaId, eventId) => (value) => [[uiaId, eventId, { payload: { evData: value } }]];
const field = (uiaId, eventId, name) => (value) => [
    [uiaId, eventId, { payload: { [name]: value } }]
];

// What the GUI is told: [msgId, path in the payload, value]; `path` is dotted.
const shows =
    (msgId, path = 'evData') =>
    (value) => [[msgId, path, value]];

const HUD_ROTATION = {
    '-3': 'Level_minus_3',
    '-2': 'Level_minus_2',
    '-1': 'Level_minus_1',
    0: 'Level_Default',
    1: 'Level_plus_1',
    2: 'Level_plus_2',
    3: 'Level_plus_3'
};

const veh = 'vehsettings';
const sys = 'syssettings';
const audio = 'audiosettings';

// key: { send(value) -> events, shows(value) -> what the GUI is told, value (when the first value other
// than the default is no value of the GUI), open (the screen that tells it, else the start-up),
// prepare, setup (before the events), alsoSaved (keys that the events save too), stored (what the key
// holds for the value) }.
const SPECS = {
    // ---- Settings > System, Clock, Display ----
    keyboardLanguage: {
        send: field(sys, 'SelectKeyboardLanguage', 'languageID'),
        shows: shows('KeyboardLanguage', 'keyboardLanguage')
    },
    languageId: {
        send: field(sys, 'SetLanguage', 'languageID'),
        shows: shows('LanguageSupported', 'languageName.languageID'),
        timers: 900
    },
    timeFormat: {
        send: field(sys, 'SetTimeFormat', 'formatTime'),
        shows: shows('TimeFormat', 'timeFormat')
    },
    temperatureUnit: {
        send: field(sys, 'SetUnitsTemperature', 'unitsTemperature'),
        shows: shows('Temperature', 'temperatureUnits')
    },
    distanceUnit: {
        send: field(sys, 'SetUnitsDistance', 'unitsDistance'),
        shows: shows('Distance', 'distanceUnits')
    },
    displayDayNightMode: {
        send: field(sys, 'SetDayNightAuto', 'displayDayNightAuto'),
        shows: shows('DayNightMode', 'dayNightSetting')
    },
    displayBrightness: {
        send: field(sys, 'SetBrightness', 'brightnessValue'),
        shows: shows('Brightness', 'brightnessSetting')
    },
    displayContrast: {
        send: field(sys, 'SetContrast', 'ContrastValue'),
        shows: shows('Contrast', 'ContrastSetting')
    },
    gpsSync: {
        send: field(sys, 'SetGpsSync', 'enableGpsSync'),
        shows: shows('GPSSync', 'enableGpsSync')
    },
    timeZoneIndex: {
        send: field(sys, 'SetTimeZone', 'timeZone'),
        shows: shows('TimeZone', 'timeZone')
    },
    daylightSavingTime: {
        send: field(sys, 'SetDaylightSavingTime', 'enable'),
        shows: shows('DayLightSavingsTime', 'dst')
    },
    toolTips: {
        send: field(sys, 'SetToolTips', 'toolTips'),
        shows: shows('ToolTips', 'toolTips')
    },
    vrExamples: {
        send: evData(sys, 'Set_VR_Example'),
        shows: shows('Get_VR_Example')
    },

    // ---- Settings > Sound ----
    soundBass: {
        send: field(audio, 'SetAudioBass', 'audioBass'),
        shows: shows('BassSetting', 'audioBass')
    },
    soundTreble: {
        send: field(audio, 'SetAudioTreble', 'audioTreble'),
        shows: shows('TrebleSetting', 'audioTreble')
    },
    soundFade: {
        send: field(audio, 'SetAudioFader', 'audioFader'),
        shows: shows('FaderSetting', 'audioFader')
    },
    soundBalance: {
        send: field(audio, 'SetAudioBalance', 'audioBalance'),
        shows: shows('BalanceSetting', 'audioBalance')
    },
    soundAutoVolume: {
        send: field(audio, 'SetAudioAutoVolume', 'audioAutoVolume'),
        shows: shows('AutoVolumeSetting', 'audioAutoVolume')
    },
    soundGuidanceVol: {
        send: field(audio, 'SetAudioGuidanceVol', 'audioGuidanceVol'),
        shows: shows('GuidanceVolSetting', 'audioGuidanceVol')
    },
    // The GUI sends booleans for these three; the setting is On or Off.
    soundCenterPoint: {
        send: (value) => [
            [audio, 'SetAudioCenterpoint', { payload: { audioCenterpoint: value === 'On' } }]
        ],
        shows: (value) => [['CenterPointSetting', 'audioCenterPoint', value === 'On']]
    },
    soundAudioPilot: {
        send: (value) => [
            [audio, 'SetAudioAudioPilot', { payload: { audioAudioPilot: value === 'On' } }]
        ],
        shows: (value) => [['AudioPilotSetting', 'audioAudioPilot', value === 'On']]
    },
    soundBeep: {
        send: (value) => [
            [audio, 'SetBeepOnOff', { payload: { enableBeepOnOff: value === 'On' } }]
        ],
        shows: (value) => [['BeepSettings', 'enableBeepOnOff', value === 'On']]
    },

    // ---- Settings > HUD (the sliders and rows have the ranges of the GUI) ----
    hudHeight: { value: 5, send: evData(veh, 'SetHudHeight'), shows: shows('HUDHeight') },
    hudBrightnessControl: {
        value: 2,
        send: evData(veh, 'SetHudBrightnessControl'),
        shows: shows('HUDBrightnessControl')
    },
    hudBrightness: {
        value: 7,
        send: evData(veh, 'SetHudBrightness'),
        shows: shows('HUDBrightness')
    },
    hudCalibration: {
        value: 1,
        send: evData(veh, 'SetHudCalibration'),
        shows: shows('HUDCalibration')
    },
    hudRotation: {
        value: 2,
        send: (value) => [[veh, 'SetHUDRotation', { payload: { evData: HUD_ROTATION[value] } }]],
        shows: (value) => [['GetHUDRotation', 'evData', HUD_ROTATION[value]]]
    },
    hudNavigation: {
        value: 1,
        send: evData(veh, 'SetHudNavigation'),
        shows: shows('HUDNavigation')
    },
    hudDisplay: { value: 2, send: evData(veh, 'SetHudOpenClose'), shows: shows('HUDDisplay') },
    hudStreetInformation: { send: evData(veh, 'SetHUDStreet'), shows: shows('GetHUDStreet') },
    hudNavigationScreen: {
        send: evData(veh, 'SelectHUDNavigation'),
        shows: shows('GetHUDNavigation')
    },

    // ---- Settings > Vehicle ----
    doorLockAT6Mode: {
        send: evData(veh, 'SetAutoDoorLockAT6'),
        shows: shows('GetAutoDoorLockAT6')
    },
    doorLockATMode: { send: evData(veh, 'SetAutoDoorLockAT'), shows: shows('GetAutoDoorLockAT') },
    doorLockMTMode: { send: evData(veh, 'SetAutoDoorLockMT'), shows: shows('GetAutoDoorLockMT') },
    keylessLockBeepVol: {
        send: evData(veh, 'SetKeylessLockBeepVol'),
        shows: shows('GetKeylessLockBeepVol')
    },
    doorRelockTimer: {
        send: evData(veh, 'SetAutoRelockTimer'),
        shows: shows('GetAutoRelockTimer')
    },
    unlockMode: { send: evData(veh, 'SetUnlockMode'), shows: shows('GetUnlockMode') },
    walkAwayLock: { send: evData(veh, 'SetWalkAwayLock'), shows: shows('GetWalkAwayLock') },
    handsFreeLiftgate: {
        send: evData(veh, 'SetHandsFreeLiftgate'),
        shows: shows('GetHandsFreeLiftgate')
    },
    // The car reports one signal: 1 is Off, else the threshold.
    speedAlarmOnOff: {
        send: evData(veh, 'SetSpeedAlarmOnOff'),
        shows: () => [['GetSpeedAlarm', 'evData', current.speedAlarmValue]]
    },
    speedAlarmValue: {
        value: 80,
        prepare: () => {
            current.speedAlarmOnOff = 'SpeedAlarm_On';
        },
        alsoSaved: { speedAlarmOnOff: 'SpeedAlarm_On' },
        send: evData(veh, 'SetSpeedAlarm'),
        shows: shows('GetSpeedAlarm')
    },
    autoWiper: { send: evData(veh, 'SetRainSensingWiper'), shows: shows('GetRainSensingWiper') },
    threeFlashTurnSignal: {
        send: evData(veh, 'Set3FlashTurnSignal'),
        shows: shows('Get3FlashTurnSignal')
    },
    turnSignalIndicatorVolume: {
        send: evData(veh, 'SetTurnSignalIndicatorVolume'),
        shows: shows('GetTurnSignalIndicatorVolume')
    },
    lightingInteriorBrightness: { send: evData(veh, 'SetILB'), shows: shows('GetILB') },
    lightingInteriorTimeoutDoorOpen: {
        send: evData(veh, 'SetInteriorLightTimeoutDoorOpen'),
        shows: shows('GetInteriorLightTimeoutDoorOpen')
    },
    lightingInteriorTimeoutDoorClosed: {
        send: evData(veh, 'SetInteriorLightTimeoutDoorClosed'),
        shows: shows('GetInteriorLightTimeoutDoorClosed')
    },
    lightingHighBeamControl: { send: evData(veh, 'SetHBC'), shows: shows('GetHBC') },
    lightingAfs: { send: evData(veh, 'SetAFS'), shows: shows('GetAFS') },
    lightingHeadlightOnWarning: {
        send: evData(veh, 'SetHeadlightOnWarning'),
        shows: shows('GetHeadlightOnWarning')
    },
    lightingHeadlightOffTimer: {
        send: evData(veh, 'SetHeadlightOffTimer'),
        shows: shows('GetHeadlightOffTimer')
    },
    lightingComingHome: { send: evData(veh, 'SetCHLT'), shows: shows('GetCHLT') },
    lightingLeavingHome: { send: evData(veh, 'SetLHL'), shows: shows('GetLHL') },
    lightingDaytimeRunningLights: {
        send: evData(veh, 'SetDaytimeRunningLights'),
        shows: shows('GetDRL')
    },
    lightingAutoHeadlightSensitivity: {
        send: evData(veh, 'SetAutoHeadlightSensitivity'),
        shows: shows('GetAutoHeadlightSensitivity')
    },

    // ---- Settings > Safety ----
    drssMode: { send: evData(veh, 'SetDRSS'), shows: shows('GetDRSS') },
    drssDistance: { send: evData(veh, 'SetDRSSDistance'), shows: shows('GetDRSSDistance') },
    sbsMode: { send: evData(veh, 'SetSBS'), shows: shows('GetSBS') },
    sbsDistance: { send: evData(veh, 'SetSBSDistance'), shows: shows('GetSBSDistance') },
    sbsBuzzerVolume: {
        send: evData(veh, 'SetSBSBuzzerVolume'),
        shows: shows('GetSBSBuzzerVolume')
    },
    scbsMode: { send: evData(veh, 'SetSCBS'), shows: shows('GetSCBS') },
    fowMode: { send: evData(veh, 'SetFOW'), shows: shows('GetFOW') },
    fowDistance: { send: evData(veh, 'SetFOWDistance'), shows: shows('GetFOWDistance') },
    fowBuzzerVolume: {
        send: evData(veh, 'SetFOWBuzzerVolume'),
        shows: shows('GetFOWBuzzerVolume')
    },
    rvmBuzzerVolume: {
        send: evData(veh, 'SetRVMBuzzerVolume'),
        shows: shows('GetRVMBuzzerVolume')
    },
    bsmSystem: { send: evData(veh, 'SetBSMSystem'), shows: shows('BSMSystem_Status') },
    bsmBuzzerVolume: {
        send: evData(veh, 'SetBSMBuzzerVolume'),
        shows: shows('GetBSMBuzzerVolume')
    },
    ldwsTiming: { send: evData(veh, 'SetLDWSTiming'), shows: shows('GetLDWSTiming') },
    ldwsWarning: { send: evData(veh, 'SetLDWSWarning'), shows: shows('GetLDWSWarning') },
    ldwsSound: { send: evData(veh, 'SetBuzzerSetting'), shows: shows('GetBuzzerSetting') },
    ldwsSoundVolume: {
        send: evData(veh, 'SetLDWSBuzzerVolume'),
        shows: shows('GetLDWSBuzzerVolume')
    },
    lasIntervention: {
        send: evData(veh, 'SetLASIntervention'),
        shows: shows('GetLASIntervention')
    },
    lasAlert: { send: evData(veh, 'SetLASAlert'), shows: shows('GetLASAlert') },
    mrccDistanceControl: {
        send: evData(veh, 'SetMRCCDistanceControl'),
        shows: shows('GetMRCCDistanceControl')
    },
    driverAttentionAlert: { send: evData(veh, 'SetDA'), shows: shows('GetDA') },
    // The parking sensor row is not sent while the 360 view monitor is installed (the test car has it).
    parkingSensor: {
        setup: () => withProfile({ equipment: { remove: ['TVM'] } }),
        send: field(veh, 'SetParkingSensor', 'parkingSensorSetting'),
        shows: shows('GetParkingSensor', 'parkingSensorSetting')
    },
    speedLimitCaution: { send: evData(veh, 'SetSLC'), shows: shows('GetSLC') },
    cautionSpeed: { send: evData(veh, 'SetCautionSpeed'), shows: shows('GetCautionSpeed') },
    speedLimitHud: { send: evData(veh, 'SetSLS_HUD'), shows: shows('GetSLS_HUD') },
    speedLimitCenter: { send: evData(veh, 'SetSLS_Center'), shows: shows('GetSLS_Center') },
    tvmAutoViewStart: {
        send: evData(veh, 'SetTVMAutoViewStart'),
        shows: shows('GetTVMAutoViewStart')
    },
    tvmVehiclePathLine: {
        send: evData(veh, 'SetTVMVehiclePathLine'),
        shows: shows('GetTVMVehiclePathLine')
    },
    tvmFrontViewDisplay: {
        send: evData(veh, 'SetTVMFrontViewDisplay'),
        shows: shows('GetTVMFrontViewDisplay')
    },

    // ---- Settings > Devices ----
    bluetooth: {
        send: (value) => [
            ['btpairing', value === 'On' ? 'ToggleBluetoothOn' : 'ToggleBluetoothOff']
        ],
        open: ['btpairing', 'SelectBluetooth'],
        shows: (value) => [['BTStatusAndList', 'pairedDeviceList.status', value === 'On' ? 1 : 0]]
    },
    wifiMode: {
        send: field('netmgmt', 'SelectWifiMode', 'wifiMode'),
        open: ['netmgmt', 'SelectNetworkManagement'],
        shows: shows('WifiMode', 'mode')
    },

    // ---- Applications > Vehicle Status Monitor > Maintenance ----
    schedMaintSetting: {
        send: field('schedmaint', 'SetSchedMaintOnOff', 'schedMaint'),
        value: 'On',
        open: ['schedmaint', 'SelectScheduledMaintenance'],
        shows: shows('SchedMaintSetting', 'schedmaintsetting')
    },
    // The GUI sends months; the setting is days.
    schedMaintTime: {
        value: 180,
        send: () => [['schedmaint', 'SetTimeValue', { payload: { TimeValue: 6 } }]],
        open: ['schedmaint', 'SelectScheduledMaintenance'],
        shows: shows('SchedMaintTimeRemaining', 'schedmaintTime')
    },
    schedMaintDistance: {
        value: 3000,
        setup: () => setBackStack(['schedmaint', 'ScheduledMaintenanceDetail']),
        send: field('schedmaint', 'SetDistanceValue', 'DistanceValue'),
        open: ['schedmaint', 'SelectScheduledMaintenance'],
        shows: shows('SchedMaintDistRemaining', 'schedmaintdistance.Distance')
    },
    tireRotationSetting: {
        send: field('schedmaint', 'SetTireRotationOnOff', 'tireRotation'),
        value: 'On',
        open: ['schedmaint', 'SelectTireRotation'],
        shows: shows('TireRotationSetting', 'tirerotationsetting')
    },
    tireRotationDistance: {
        value: 5000,
        setup: () => setBackStack(['schedmaint', 'TireRotationDetail']),
        send: field('schedmaint', 'SetDistanceValue', 'DistanceValue'),
        open: ['schedmaint', 'SelectTireRotation'],
        shows: shows('TireRotationDistRemaining', 'tirerotationdistance.Distance')
    },
    oilMaintSetting: {
        send: field('schedmaint', 'SetOilChange', 'oilChange'),
        value: 'On',
        open: ['schedmaint', 'SelectOilChange'],
        shows: shows('OilMaintSetting', 'oilmaintsetting')
    },
    oilMaintDistance: {
        value: 5000,
        setup: () => setBackStack(['schedmaint', 'OilChangeDetail']),
        send: field('schedmaint', 'SetDistanceValue', 'DistanceValue'),
        open: ['schedmaint', 'SelectOilChange'],
        shows: shows('OilMaintenanceDistanceChange', 'distance.Distance')
    },

    // ---- FM radio settings (the screens ask for them when the source opens) ----
    radioAf: {
        send: (value) => [['fmradio', value === 'On' ? 'TurnOnAF' : 'TurnOffAF']],
        open: (ws) => fmradioApp.sendState(ws),
        shows: (value) => [['SettingStatus', 'setting_mode', value.toUpperCase(), 'AF_SETTING']]
    },
    radioReg: {
        prepare: () => {
            current.radioAf = 'On';
        },
        alsoSaved: { radioAf: 'On' },
        send: (value) => [['fmradio', value === 'On' ? 'TurnOnREG' : 'TurnOffREG']],
        open: (ws) => fmradioApp.sendState(ws),
        shows: (value) => [['SettingStatus', 'setting_mode', value.toUpperCase(), 'REG_SETTING']]
    },
    radioTa: {
        send: (value) => [
            ['fmradio', value === 'On' ? 'SelectTrafficAlertOn' : 'SelectTrafficAlertOff']
        ],
        open: (ws) => fmradioApp.sendState(ws),
        shows: (value) => [['SettingStatus', 'setting_mode', value.toUpperCase(), 'TA_SETTING']]
    }
};

// The emulator state: changed by the GUI or by the controls of the panel, kept in the state file. These are
// not reset by anything the GUI offers (the clock by the factory reset only).
const STATE_SPECS = {
    lastAudioSources: {
        act: () => {
            amradioApp.register();
            dispatcher(createMockWs(), 'system', 'SelectRadioAM');
        },
        alsoSaved: { radioBand: 'AM' },
        value: ['amradio', 'fmradio', 'amradio']
    },
    fmFreq: { act: () => tuner.tuneTo(99.5), value: 99.5 },
    amFreq: {
        act: () => {
            tuner.setBand('AM');
            tuner.tuneTo(1008);
        },
        value: 1008,
        alsoSaved: { radioBand: 'AM' }
    },
    radioBand: { act: () => tuner.setBand('AM'), value: 'AM' },
    amAutoMemory: {
        act: (t) => {
            const timers = useMockTimers(t);
            tuner.setBand('AM');
            tuner.updateAutoMemory();
            timers.tick(tuner.config.autoMemoryMs);
        },
        alsoSaved: { radioBand: 'AM' },
        value: (saved) => saved.amAutoMemory
    },
    cdDisc: { act: () => discDrive.setDisc('audioCd'), value: 'audioCd' },
    usbSockets: { act: () => usbPorts.setPlugged('A', true), value: { A: true, B: false } },
    clockOffsetSeconds: {
        act: () => {
            const now = Math.round(Date.now() / 1000);
            dispatcher(createMockWs(), sys, 'SetTime', {
                payload: { u32TimestampSec: now + 3600 }
            });
        },
        value: (saved) => saved.clockOffsetSeconds
    }
};

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function read(file) {
    return fs.existsSync(file) ? readJson(file) : {};
}

function get(object, path) {
    return path.split('.').reduce((value, name) => value?.[name], object);
}

// The last message with this id (and, for SettingStatus, this setting_type).
function lastMessage(ws, msgId, type) {
    const found = ws.messages.filter(
        (m) =>
            m.msgType === 'msg' &&
            m.msgId === msgId &&
            (type === undefined || m.params.payload.setting_type === type)
    );
    return found.at(-1);
}

// A store started from the two files, as a restart of the server would.
function restarted() {
    return createSettings({
        userFile: settings.USER_SETTINGS_FILE,
        stateFile: settings.STATE_FILE
    });
}

describe('every setting the user can change', () => {
    useCleanState({ stubSave: false });
    before(() => {
        coldStart.config.bootDelayMs = 0;
    });
    beforeEach(() => {
        fs.rmSync(settings.USER_SETTINGS_FILE, { force: true });
        fs.rmSync(settings.STATE_FILE, { force: true });
    });

    // What a GUI that loads again (the page reloaded, the unit restarted) is told.
    function reloadedGui(t) {
        const ws = createMockWs();
        dispatcher(ws, 'common', 'Global.GetStartupSettings');
        t.mock.timers.tick(60000);
        systemApp.cancelColdStart(ws);
        return ws;
    }

    for (const row of TABLE.filter((r) => r.scope === 'user')) {
        const spec = SPECS[row.key];
        describe(row.key, () => {
            it('has a test', () => {
                assert.ok(spec, `${row.key} is a user setting with no GUI path in SPECS`);
            });
            if (!spec) {
                return;
            }

            it('is changed by the GUI, shown again, saved alone, kept over a restart and reset', (t) => {
                useMockTimers(t);
                spec.setup?.();
                spec.prepare?.();
                const value = spec.value ?? otherValue(row);
                assert.ok(!sameValue(value, row.default), 'the test value is not the default');

                for (const [uiaId, eventId, params] of spec.send(value)) {
                    dispatcher(createMockWs(), uiaId, eventId, params);
                }
                if (spec.timers) {
                    t.mock.timers.tick(spec.timers);
                }
                const held =
                    row.key === 'languageId' ? settings.currentLanguageId : current[row.key];
                assert.deepEqual(held, value, 'the setting holds the value');

                // The GUI that loads again is told the value at the start-up, or by the screen that
                // opens (where the server sends it on entry).
                const guis = [];
                if (spec.open) {
                    const ws = createMockWs();
                    if (typeof spec.open === 'function') {
                        spec.open(ws);
                    } else {
                        dispatcher(ws, ...spec.open);
                    }
                    guis.push(ws);
                } else {
                    guis.push(reloadedGui(t));
                }
                for (const ws of guis) {
                    for (const [msgId, path, expected, type] of spec.shows(value)) {
                        const message = lastMessage(ws, msgId, type);
                        assert.ok(message, `${msgId} was not sent`);
                        assert.deepEqual(get(message.params.payload, path), expected, msgId);
                    }
                }

                // The file holds this key and what the events saved with it, and nothing else.
                assert.deepEqual(
                    read(settings.USER_SETTINGS_FILE),
                    { [row.key]: value, ...spec.alsoSaved },
                    'user file'
                );
                assert.deepEqual(read(settings.STATE_FILE), {}, 'no state file content');
                const store = restarted();
                const back =
                    row.key === 'languageId'
                        ? store.currentLanguageId
                        : store.currentSettings[row.key];
                assert.deepEqual(back, value, 'a start from the files gives the value');
                assert.deepEqual(store.currentSettings, current, 'and the same settings');

                // The factory reset puts the default back and leaves nothing in the file.
                settings.resetAll();
                settings.saveUserSettings();
                assert.deepEqual(read(settings.USER_SETTINGS_FILE), {}, 'reset: user file');
                // The reset of its group does it for this key alone.
                for (const group of row.groups) {
                    assert.ok(Object.hasOwn(GROUPS, group));
                    current[row.key] = structuredClone(value);
                    settings.resetGroup(group);
                    assert.deepEqual(current[row.key], row.default, `${group} reset`);
                }
            });
        });
    }

    for (const [key, spec] of Object.entries(STATE_SPECS)) {
        it(`${key} (emulator state) is saved alone in the state file and kept over a restart`, (t) => {
            spec.act(t);
            const saved = read(settings.STATE_FILE);
            const value = typeof spec.value === 'function' ? spec.value(saved) : spec.value;
            assert.deepEqual(current[key], value);
            assert.deepEqual(saved, { [key]: value, ...spec.alsoSaved }, 'state file');
            assert.deepEqual(read(settings.USER_SETTINGS_FILE), {}, 'user file');
            assert.deepEqual(restarted().currentSettings, current, 'a start from the files');
        });
    }

    it('every row of the table has a test, and no test is left over', () => {
        const user = TABLE.filter((r) => r.scope === 'user').map((r) => r.key);
        const state = TABLE.filter((r) => r.scope === 'state').map((r) => r.key);
        assert.deepEqual(Object.keys(SPECS).sort(), user.sort());
        assert.deepEqual(Object.keys(STATE_SPECS).sort(), state.sort());
    });

    it('the startup message of the clock tells the time that was set by hand', () => {
        const now = Math.round(Date.now() / 1000);
        dispatcher(createMockWs(), sys, 'SetTime', { payload: { u32TimestampSec: now + 7200 } });
        const ws = createMockWs();
        startup.sendCurrentTimeEpoch(ws);
        assert.ok(Math.abs(ws.messages[0].params.payload.u32TimestampSec - (now + 7200)) < 3);
        assert.equal(clockOffset.get(), current.clockOffsetSeconds);
        assert.ok(rowOf('clockOffsetSeconds'));
    });
});
