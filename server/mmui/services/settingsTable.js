// The table of every setting of the head unit: one row per key. Everything else is generated from
// it (the defaults, the keys that are saved, the validation of a file read at start, the reset
// groups), see settings.js. Data only: no state, no file access.
//
// A row has
//   key       the name in settings.currentSettings and in the files
//   scope     'user'  what the user set in the car UI; survives a restart, is returned to the
//                     factory defaults by a reset
//             'state' what the emulator remembers about the world (the disc in the drive, the
//                     sockets, the radio); survives a restart, and no reset touches it (EC 88)
//   kind      what a valid value is (see KINDS and check())
//   default   the factory default, read-only data
//   source    where the default comes from: 'firmware: <file or function> ...' (a decoded fact),
//             'firmware: ... [I]' (inferred), 'log', 'EC <n>: ...' (an emulator choice, analysis 17
//             section 12) or 'unknown' (kept from the earlier emulator, no evidence either way)
//   groups    the reset groups the key belongs to (GROUPS); a user key is always reset by the
//             factory reset, the groups are the narrower resets of the GUI
//   reset     optional { variant: value }: another value for a reset group with that variant
//   fromVehicle  the default depends on the vehicle (the key is left out of the settings until the
//             user chooses it, see the language)
//
// The firmware files named in the sources are in the jci/ tree: settings/configurations/*.xml (the
// CMU registry defaults that a reset restores) and the UIA libraries. The analysis is in
// fw-74.00.324A/analysis/31b-settings-defaults-and-reset.md.

const XML = 'jci/settings/configurations/blm_settings-system.xml';
const ECU =
    'EC 87: the default lives in the ECU of the car, not in the firmware; the earlier value is kept';
const UNKNOWN = 'unknown';

// The reset groups: the GUI resets of the firmware (31b section 1). `firmware` is the group id of
// SETTINGS_Reset_SettingsGroup_svc; the reset of a group returns exactly its keys to their defaults.
const GROUPS = {
    display: { gui: 'syssettings Display > Reset (R2)', firmware: 1000 },
    // R3 resets the phone, phonebook, messaging and Mobile 911 settings: the emulator has none (EC 90).
    communication: { gui: 'syssettings Communication Settings > Reset (R3)', firmware: null },
    hud: { gui: 'vehsettings HUD > Reset (R4)', firmware: 1006 },
    hudDisplayInfo: { gui: 'vehsettings HUD > Display information > Reset (R4)', firmware: 1006 },
    sli: { gui: 'vehsettings Speed Limit Information > Reset (R4)', firmware: 1025 },
    turn: { gui: 'vehsettings Turn Signal > Reset (R4)', firmware: 1018 },
    lighting: { gui: 'vehsettings Lighting > Reset (R4)', firmware: 1017 },
    doorLock: { gui: 'vehsettings Door Lock > Reset (R4)', firmware: 1019 },
    drss: { gui: 'vehsettings DRSS > Reset (R4)', firmware: 1013 },
    sbs: { gui: 'vehsettings SBS and SBS/SCBS > Reset (R4)', firmware: 1014 },
    fow: { gui: 'vehsettings FOW > Reset (R4)', firmware: 1015 },
    // LDWS and LAS both call ResetLDWS in the firmware.
    ldws: { gui: 'vehsettings LDWS and LAS > Reset (R4)', firmware: 1016 }
    // The Reset of the maintenance detail screens (schedmaint) is no settings reset: it asks the vehicle
    // status monitor to start the counter again and writes no setting (EC 90, analysis 33).
};

// What a valid value is. `check` returns the value to keep (it may normalise) or undefined.
const isInt = (value) => Number.isInteger(value);
const KINDS = {
    enum: {
        check: (kind, value) => (kind.values.includes(value) ? value : undefined)
    },
    int: {
        check: (kind, value) =>
            isInt(value) && value >= kind.min && value <= kind.max ? value : undefined
    },
    number: {
        check: (kind, value) =>
            typeof value === 'number' &&
            Number.isFinite(value) &&
            value >= kind.min &&
            value <= kind.max
                ? value
                : undefined
    },
    text: {
        check: (kind, value) =>
            typeof value === 'string' && value.length <= 80 && kind.pattern.test(value)
                ? value
                : undefined
    },
    // Three names of audio sources: active, previous, broadcast.
    sources: {
        check: (_kind, value) =>
            Array.isArray(value) &&
            value.length === 3 &&
            value.every((item) => typeof item === 'string' && /^[a-z0-9]{1,24}$/i.test(item))
                ? [...value]
                : undefined
    },
    intList: {
        check: (kind, value) =>
            Array.isArray(value) &&
            value.length <= kind.maxLength &&
            value.every((item) => isInt(item) && item >= kind.min && item <= kind.max)
                ? [...value]
                : undefined
    },
    // { A: bool, B: bool }.
    sockets: {
        check: (_kind, value) =>
            value && typeof value === 'object' && !Array.isArray(value)
                ? { A: Boolean(value.A), B: Boolean(value.B) }
                : undefined
    }
};

const oneOf = (...values) => ({ type: 'enum', values });
const onOff = oneOf('On', 'Off');
const int = (min, max) => ({ type: 'int', min, max });
const text = (pattern = /^\S.*$/) => ({ type: 'text', pattern });
const HUD_INT = int(-100, 100);

function user(key, kind, defaultValue, source, groups = [], extra = {}) {
    return { key, scope: 'user', kind, default: defaultValue, source, groups, ...extra };
}

function state(key, kind, defaultValue, source) {
    return { key, scope: 'state', kind, default: defaultValue, source, groups: [] };
}

// The display language of the firmware depends on the region and the destination while the user has
// not chosen one (BLM_SETTINGS_SetLanguageAccordingToRegionAndDestination, table at 0xf3850 of
// svcjciblmsettings.so, 31b section 2.3): rows are { region, destinations, language }.
const LANGUAGE_BY_REGION = [
    { region: 2, destinations: [2], language: 'LANGS_US_ENGLISH' },
    { region: 2, destinations: [10], language: 'LANGS_NA_SPANISH' },
    { region: 1, destinations: [3, 4, 6, 7], language: 'LANGS_UK_ENGLISH' },
    { region: 1, destinations: [11], language: 'LANGS_PT_PORTUGUESE' },
    { region: 3, destinations: [5], language: 'LANGS_AU_ENGLISH' },
    { region: 3, destinations: [6, 7], language: 'LANGS_UK_ENGLISH' },
    { region: 4, destinations: [8], language: 'LANGS_MN_CHINESE' },
    { region: 5, destinations: [1], language: 'LANGS_JA_JAPANESE' }
];
// No row for the region and destination: the registry default (SystemSettings/LanguageDisplay 4).
// The firmware's own fallback is odd and not verified (31b), so this is an emulator choice (EC 91).
const FALLBACK_LANGUAGE = 'LANGS_UK_ENGLISH';

function languageFor(region, destination) {
    const row = LANGUAGE_BY_REGION.find(
        (entry) => entry.region === region && entry.destinations.includes(destination)
    );
    return row ? row.language : FALLBACK_LANGUAGE;
}

const ROWS = [
    // ---- Settings > System: locale and clock (syssettings) ----
    user(
        'keyboardLanguage',
        text(/^LANGS_KB_[A-Z0-9_]+$/),
        'LANGS_KB_UK_ENGLISH',
        `firmware: ${XML} SystemSettings/KeyboardLanguage 4 (KeyboardLanguagesToStr: 4 = LANGS_KB_UK_ENGLISH)`
    ),
    user(
        'languageId',
        text(/^LANGS_[A-Z0-9_]+$/),
        languageFor(1, 3),
        `firmware: SystemSettings/LanguageDisplay 4 and BLM_SETTINGS_SetLanguageAccordingToRegionAndDestination (0xf3850); EC 91 when no row fits`,
        [],
        { fromVehicle: true }
    ),
    user(
        'timeFormat',
        oneOf('hrs12', 'hrs24'),
        'hrs24',
        `firmware: ${XML} Time/TimeFormat 2 (TimeFormatToStr: 2 = hrs24)`
    ),
    user(
        'temperatureUnit',
        oneOf('Fahrenheit', 'Celsius'),
        'Celsius',
        `firmware: ${XML} SystemSettings/UnitsTemperature 1 (TempUnitsToStr: 1 = Celsius)`
    ),
    user(
        'distanceUnit',
        oneOf('Miles', 'Kilometers'),
        'Kilometers',
        `firmware: ${XML} SystemSettings/UnitsDistance 1 (DistanceUnitsToStr: 1 = Kilometers)`
    ),
    user(
        'displayDayNightMode',
        oneOf('Auto', 'Day', 'Night'),
        'Auto',
        `firmware: ${XML} Display/DisplayDayNight 1 (DayNightAutoToStr: 1 = Auto)`,
        ['display']
    ),
    user('displayBrightness', int(-5, 5), 0, `firmware: ${XML} Display/DisplayBrightness 0`, [
        'display'
    ]),
    user(
        'displayContrast',
        int(-5, 5),
        0,
        `firmware: ${XML} Display/ContrastSigned 0 [I]: the GUI slider is -5..5`,
        ['display']
    ),
    user(
        'gpsSync',
        onOff,
        'On',
        `firmware: ${XML} Time/GPS_Sync 1 (Client_Get_GpsSync_cb: 1 -> "On")`
    ),
    user(
        'timeZoneIndex',
        int(0, 100),
        34,
        `firmware: ${XML} Time/TimeZone 35 [I]: 1-based, the emulator index is 0-based (UTC)`
    ),
    user('daylightSavingTime', onOff, 'Off', `firmware: ${XML} Time/TimeDST 0 (minutes; 0 = Off)`),
    // Settings > System: "Tool Tips" (always shown) and "VR Examples" (North America only). The registry
    // nodes are 1-based like the list of the GUI, where 1 is On: ToolTips 1 = On, VR_Examples 2 = Off [I].
    user(
        'toolTips',
        onOff,
        'On',
        `firmware: ${XML} SystemSettings/ToolTips 1 [I]: the GUI's own start value is On too`
    ),
    user('vrExamples', onOff, 'Off', `firmware: ${XML} SystemSettings/VR_Examples 2 [I]`),

    // ---- Settings > Vehicle > HUD (vehsettings) ----
    user('hudHeight', HUD_INT, 0, UNKNOWN, ['hud']),
    user('hudBrightnessControl', HUD_INT, 1, UNKNOWN, ['hud']),
    user('hudBrightness', HUD_INT, 0, UNKNOWN, ['hud']),
    user('hudCalibration', HUD_INT, 0, UNKNOWN, ['hud']),
    user('hudRotation', HUD_INT, 0, UNKNOWN, ['hud']),
    user(
        'hudNavigation',
        int(1, 2),
        2,
        `firmware: ${XML} HUD/NavigationSignal 2 (Blm_Set_HUD_Navigation passes the value unchanged)`,
        ['hud', 'hudDisplayInfo']
    ),
    user('hudDisplay', HUD_INT, 1, UNKNOWN, ['hud']),
    user(
        'hudStreetInformation',
        oneOf('Street_Off', 'Street_On_Demand', 'Street_Always'),
        'Street_On_Demand',
        `firmware: ${XML} HUD/StreetInformation 2; Blm_Set_HUD_Street (libjciuiavehsettings.so 0x28d0c) writes enum + 1, so 2 = Street_On_Demand`,
        ['hud', 'hudDisplayInfo']
    ),
    user(
        'hudNavigationScreen',
        oneOf(
            'Navigation_Off',
            'Navigation_Maneuver',
            'Navigation_LaneGuidance',
            'Navigation_Streetname'
        ),
        'Navigation_LaneGuidance',
        `firmware: ${XML} HUD/CHudNavigation 3; Blm_Set_CHUD_Navigation (libjciuiavehsettings.so 0x28e50) writes enum + 1, so 3 = Navigation_LaneGuidance`,
        ['hud', 'hudDisplayInfo']
    ),

    // ---- Settings > Vehicle > Door Lock, Speed Alarm, Wiper, Turn Signal, Lighting ----
    // The three auto door lock lists of the GUI (the car shows the first fitted of AT6, AT, MT): one
    // key each, as the registry has one node each (AutoDoorLockAT, DoorLockModeAT6, AutoDoorLockMT).
    // The values are the ones the GUI sends (vehsettingsApp.js, SetAutoDoorLockAT6 / AT / MT).
    user(
        'doorLockAT6Mode',
        oneOf(
            'AT6_Shift_OutOfPark_UnlockInPark',
            'AT6_Shift_OutOfPark',
            'AT6_Driving_Unlock_In_Park',
            'AT6_DrivingUnlock_IGN_Off',
            'AT6_Driving',
            'AT6_Off'
        ),
        'AT6_Off',
        ECU,
        ['doorLock']
    ),
    user(
        'doorLockATMode',
        oneOf(
            'AT5_Lock_OutOfPark',
            'AT5_Shift_OutOfPark',
            'AT5_DrivingUnlock_IGN_Off',
            'AT5_Driving',
            'AT5_Off'
        ),
        'AT5_Off',
        `${ECU} (EC 92: the GUI's start value, the key is new)`,
        ['doorLock']
    ),
    user(
        'doorLockMTMode',
        oneOf('MT_DrivingUnlock_IGN_Off', 'MT_Driving', 'MT_Off'),
        'MT_Off',
        `${ECU} (EC 92: the GUI's start value, the key is new)`,
        ['doorLock']
    ),
    user(
        'keylessLockBeepVol',
        oneOf('KBV_Big', 'KBV_Middle', 'KBV_Small', 'KBV_Off'),
        'KBV_Middle',
        ECU,
        ['doorLock']
    ),
    user(
        'doorRelockTimer',
        oneOf('Door_Relock_90_Sec', 'Door_Relock_60_Sec', 'Door_Relock_30_Sec'),
        'Door_Relock_60_Sec',
        ECU,
        ['doorLock']
    ),
    user(
        'unlockMode',
        oneOf('Unlock_AllSeat', 'Unlock_DriverSeat', 'Unlock_In_Park', 'Unlock_IGN_Off'),
        'Unlock_DriverSeat',
        ECU,
        ['doorLock']
    ),
    user('walkAwayLock', oneOf('WalkAwayLock_On', 'WalkAwayLock_Off'), 'WalkAwayLock_Off', ECU, [
        'doorLock'
    ]),
    user(
        'handsFreeLiftgate',
        oneOf('HandsFreeLiftgate_On', 'HandsFreeLiftgate_Off'),
        'HandsFreeLiftgate_Off',
        ECU,
        ['doorLock']
    ),
    user('speedAlarmOnOff', oneOf('SpeedAlarm_On', 'SpeedAlarm_Off'), 'SpeedAlarm_Off', UNKNOWN),
    // The GUI clamps the value per distance unit (km/h from 30 to 250, mph from 20 to 150); 30 is
    // the lowest km/h value and the default unit is kilometers.
    user('speedAlarmValue', int(20, 250), 30, UNKNOWN),
    user('autoWiper', oneOf('RSW_On', 'RSW_Off'), 'RSW_Off', UNKNOWN),
    user(
        'threeFlashTurnSignal',
        oneOf('Three_Flash_On', 'Three_Flash_Off'),
        'Three_Flash_Off',
        ECU,
        ['turn']
    ),
    user(
        'turnSignalIndicatorVolume',
        oneOf('Turn_Volume_Big', 'Turn_Volume_Small'),
        'Turn_Volume_Small',
        ECU,
        ['turn']
    ),
    user(
        'lightingInteriorBrightness',
        oneOf('ILB_Bright', 'ILB_Medium', 'ILB_Dark', 'ILB_Off'),
        'ILB_Medium',
        ECU,
        ['lighting']
    ),
    user(
        'lightingInteriorTimeoutDoorOpen',
        oneOf('ILTDO_60_Min', 'ILTDO_30_Min', 'ILTDO_10_Min'),
        'ILTDO_10_Min',
        ECU,
        ['lighting']
    ),
    user(
        'lightingInteriorTimeoutDoorClosed',
        oneOf('ILTDC_60_Sec', 'ILTDC_30_Sec', 'ILTDC_15_Sec', 'ILTDC_7_5_Sec'),
        'ILTDC_7_5_Sec',
        ECU,
        ['lighting']
    ),
    user('lightingHighBeamControl', oneOf('HBC_On', 'HBC_Off'), 'HBC_Off', ECU, ['lighting']),
    user('lightingAfs', oneOf('AFS_On', 'AFS_Off'), 'AFS_Off', ECU, ['lighting']),
    user('lightingHeadlightOnWarning', oneOf('HOW_Big', 'HOW_Small', 'HOW_Off'), 'HOW_Off', ECU, [
        'lighting'
    ]),
    user(
        'lightingHeadlightOffTimer',
        oneOf('HOT_120_Sec', 'HOT_90_Sec', 'HOT_60_Sec', 'HOT_30_Sec', 'HOT_OFF'),
        'HOT_OFF',
        ECU,
        ['lighting']
    ),
    user(
        'lightingComingHome',
        oneOf('CHL_120_SEC', 'CHL_90_SEC', 'CHL_60_SEC', 'CHL_30_SEC', 'CHL_OFF'),
        'CHL_OFF',
        ECU,
        ['lighting']
    ),
    user('lightingLeavingHome', oneOf('LHL_On', 'LHL_Off'), 'LHL_Off', ECU, ['lighting']),
    user('lightingDaytimeRunningLights', oneOf('DRL_On', 'DRL_Off'), 'DRL_Off', ECU, ['lighting']),
    user(
        'lightingAutoHeadlightSensitivity',
        oneOf('AHS_Extra_High', 'AHS_High', 'AHS_Standard', 'AHS_Low', 'AHS_Extra_Low'),
        'AHS_Standard',
        ECU,
        ['lighting']
    ),

    // ---- Settings > Safety (vehsettings) ----
    user('drssMode', oneOf('DRSS_On', 'DRSS_Off'), 'DRSS_Off', ECU, ['drss']),
    user(
        'drssDistance',
        oneOf('DRSS_Distance_Short', 'DRSS_Distance_Middle', 'DRSS_Distance_Long'),
        'DRSS_Distance_Short',
        ECU,
        ['drss']
    ),
    user('sbsMode', oneOf('SBS_On', 'SBS_Off'), 'SBS_Off', ECU, ['sbs']),
    // The SBS/SCBS J36 IPM variant stores the SCBS distance names in the same key.
    user(
        'sbsDistance',
        oneOf(
            'SBS_Distance_Short',
            'SBS_Distance_Long',
            'SCBSDistance_Short',
            'SCBSDistance_Middle',
            'SCBSDistance_Long'
        ),
        'SBS_Distance_Short',
        ECU,
        ['sbs'],
        { reset: { j36ipm: 'SCBSDistance_Middle' } }
    ),
    user(
        'sbsBuzzerVolume',
        oneOf('SBS_Vol_No_Alarm', 'SBS_Vol_Big', 'SBS_Vol_Small'),
        'SBS_Vol_No_Alarm',
        ECU,
        ['sbs'],
        { reset: { j36ipm: 'SBS_Vol_Big' } }
    ),
    user('scbsMode', oneOf('SCBS_On', 'SCBS_Off'), 'SCBS_Off', ECU, ['sbs'], {
        reset: { j36ipm: 'SCBS_On' }
    }),
    user('fowMode', oneOf('FOW_On', 'FOW_Off'), 'FOW_Off', ECU, ['fow']),
    user(
        'fowDistance',
        oneOf('FOW_Distance_Short', 'FOW_Distance_Long'),
        'FOW_Distance_Short',
        ECU,
        ['fow']
    ),
    user(
        'fowBuzzerVolume',
        oneOf('FOW_Vol_No_Alarm', 'FOW_Vol_Big', 'FOW_Vol_Small'),
        'FOW_Vol_No_Alarm',
        ECU,
        ['fow']
    ),
    user(
        'rvmBuzzerVolume',
        oneOf('RVM_Vol_Big', 'RVM_Vol_Small', 'RVM_Vol_No_Alarm'),
        'RVM_Vol_No_Alarm',
        `${ECU} (EC 92: the GUI's start value, the key is new)`
    ),
    user('bsmSystem', oneOf('BSM_On', 'BSM_Off'), 'BSM_On', UNKNOWN),
    user(
        'bsmBuzzerVolume',
        oneOf('BSM_Vol_No_Alarm', 'BSM_Vol_Big', 'BSM_Vol_Small'),
        'BSM_Vol_No_Alarm',
        UNKNOWN
    ),
    user(
        'ldwsTiming',
        oneOf(
            'LDWS_Timing_Online',
            'LDWS_Timing_Insideline',
            'LDWS_Timing_Automaticaly',
            'LDWS_Timing_Outsideline'
        ),
        'LDWS_Timing_Online',
        ECU,
        ['ldws']
    ),
    user(
        'ldwsWarning',
        oneOf('LDWS_Warning_Rare', 'LDWS_Warning_Med', 'LDWS_Warning_Ofen'),
        'LDWS_Warning_Rare',
        ECU,
        ['ldws']
    ),
    user(
        'ldwsSound',
        oneOf('LDWS_Sound_Buzzer', 'LDWS_Sound_Rumber', 'LDWS_Sound_Vibration'),
        'LDWS_Sound_Buzzer',
        ECU,
        ['ldws']
    ),
    user(
        'ldwsSoundVolume',
        oneOf('LDWS_Vol_High', 'LDWS_Vol_Med', 'LDWS_Vol_Low'),
        'LDWS_Vol_High',
        ECU,
        ['ldws']
    ),
    user(
        'lasIntervention',
        oneOf('LAS_Intervention_On', 'LAS_Intervention_Off'),
        'LAS_Intervention_Off',
        ECU,
        ['ldws']
    ),
    user('lasAlert', oneOf('LAS_Alert_On', 'LAS_Alert_Off'), 'LAS_Alert_Off', ECU, ['ldws']),
    user(
        'mrccDistanceControl',
        oneOf('MRCCDistanceControl_On', 'MRCCDistanceControl_Off'),
        'MRCCDistanceControl_Off',
        UNKNOWN
    ),
    user('driverAttentionAlert', oneOf('DA_On', 'DA_Off'), 'DA_Off', UNKNOWN),
    user(
        'parkingSensor',
        onOff,
        'Off',
        `${UNKNOWN}: ${XML} Vehicle/ParkingSensor 1 is restored by group 1010, its meaning is not decoded`
    ),
    user(
        'speedLimitCaution',
        oneOf('SLC_Off', 'SLC_Sign', 'SLC_Sign_Buzzer'),
        'SLC_Sign',
        `firmware: ${XML} SpeedLimitInformation/SpeedLimitCaution 2; Blm_Set_SLC (libjciuiavehsettings.so 0x2930c) writes enum + 1, so 2 = SLC_Sign`,
        ['sli']
    ),
    user(
        'cautionSpeed',
        oneOf('SLCS_0', 'SLCS_5', 'SLCS_10', 'SLCS_3_mile', 'SLCS_5_mile'),
        'SLCS_0',
        `firmware: ${XML} SpeedLimitInformation/CautionSpeed 1 [I]: enum + 1 like the caution`,
        ['sli']
    ),
    user(
        'speedLimitHud',
        oneOf('SLS_HUD_On', 'SLS_HUD_Off'),
        'SLS_HUD_On',
        `firmware: ${XML} SpeedLimitInformation/SpeedSignHUD 1; Blm_Set_SLS_HUD (libjciuiavehsettings.so 0x294b4) writes On as 1 and Off as 2`,
        ['sli']
    ),
    user(
        'speedLimitCenter',
        oneOf('SLS_Center_On', 'SLS_Center_Off'),
        'SLS_Center_On',
        `firmware: ${XML} SpeedLimitInformation/SpeedSignCentralDisplay 1 [I]: the same coding as the HUD sign`,
        ['sli']
    ),
    user(
        'tvmAutoViewStart',
        onOff,
        'On',
        `${UNKNOWN}: ${XML} TVM/AutoViewStart 1, mapping not decoded`
    ),
    user(
        'tvmVehiclePathLine',
        onOff,
        'On',
        `${UNKNOWN}: ${XML} TVM/VehiclePathLine 2, mapping not decoded`
    ),
    user(
        'tvmFrontViewDisplay',
        onOff,
        'Off',
        `${UNKNOWN}: ${XML} TVM/FrontView 1, mapping not decoded`
    ),

    // ---- Settings > Devices ----
    user(
        'bluetooth',
        onOff,
        'On',
        'firmware: jci/settings/configurations/blm_bca-system.xml btsetting 1 [I]: Bluetooth on'
    ),
    user(
        'wifiMode',
        int(0, 2),
        0,
        `${UNKNOWN}: blm_nms-system.xml WifiState 3 is out of range, svcjcinms corrects it after the region check`
    ),

    // ---- FM radio settings (Settings of the FM screen; TA is shared with AM) ----
    // The radio service keeps them (not in the registry file). The firmware's start values are not
    // known: Off is the emulator's choice (EC 16), and they are kept like the rest of the user's settings (EC 92).
    user('radioAf', onOff, 'Off', "EC 16, EC 92: the start value is the emulator's"),
    user('radioReg', onOff, 'Off', "EC 16, EC 92: the start value is the emulator's"),
    user('radioTa', onOff, 'Off', "EC 16, EC 92: the start value is the emulator's"),

    // ---- Applications > Vehicle Status Monitor > Maintenance ----
    user(
        'schedMaintSetting',
        onOff,
        'Off',
        'firmware: jci/settings/configurations/blm_vwm-system.xml vwmSchdMaintSetting 0 (Off)'
    ),
    user('schedMaintDistance', int(0, 99999), 15000, UNKNOWN),
    user('schedMaintTime', int(0, 9999), 360, UNKNOWN),
    user(
        'tireRotationSetting',
        onOff,
        'Off',
        'firmware: jci/settings/configurations/blm_vwm-system.xml vwmTireRotSetting 0 (Off)'
    ),
    user('tireRotationDistance', int(0, 99999), 10000, UNKNOWN),
    // In the Manual_Only variant the setting is On or Off (Flexible and Fixed belong to another one).
    user(
        'oilMaintSetting',
        oneOf('On', 'Off', 'Flexible', 'Fixed'),
        'Off',
        'firmware: jci/settings/configurations/blm_vwm-system.xml vwmOilChangeSetting 0 [I]: Off'
    ),
    user(
        'oilMaintDistance',
        int(0, 99999),
        3700,
        `${UNKNOWN}: the interval is not in the firmware (vwm*Rem values are 99999 = invalid); the value was read from a real display`
    ),

    // ---- Settings > Sound (audiosettings) ----
    // The sound profile is held by the amplifier of the car; the CMU keeps only the beep (31b 2.4).
    user('soundBass', int(-6, 6), 0, UNKNOWN),
    user('soundTreble', int(-6, 6), 0, UNKNOWN),
    user('soundFade', int(-8, 8), 0, UNKNOWN),
    user('soundBalance', int(-8, 8), 0, UNKNOWN),
    user('soundAutoVolume', int(0, 7), 0, UNKNOWN),
    user('soundGuidanceVol', int(0, 63), 30, UNKNOWN),
    user('soundCenterPoint', onOff, 'Off', UNKNOWN),
    user('soundAudioPilot', onOff, 'Off', UNKNOWN),
    user(
        'soundBeep',
        onOff,
        'On',
        `firmware: ${XML} AudioSettings/AudioBeep 1 [I]: read by Client_AudioBeep_U8_cb, nonzero enables the beep`
    ),

    // ---- Emulator state: not user settings (EC 88) ----
    // [active, previous, broadcast] of VBS_AM_SetLastMode (EC 33).
    state('lastAudioSources', { type: 'sources' }, ['fmradio', 'fmradio', 'fmradio'], 'EC 33'),
    state(
        'fmFreq',
        { type: 'number', min: 64, max: 110 },
        87.7,
        `firmware: jci/settings/configurations/blm_radio-system.xml radio/FMFreq 87.7 (names: EC 1)`
    ),
    // AM in kHz: the European long wave starts at 153, the American medium wave ends at 1710.
    state(
        'amFreq',
        int(153, 1710),
        530,
        'firmware: jci/settings/configurations/blm_radio-system.xml radio/AMFreq 530 (names: EC 1)'
    ),
    state(
        'radioBand',
        oneOf('FM', 'AM'),
        'FM',
        'firmware: jci/settings/configurations/blm_radio-system.xml radio/Band 2 = FM (names: EC 1)'
    ),
    state('amAutoMemory', { type: 'intList', min: 153, max: 1710, maxLength: 100 }, [], 'EC 45'),
    state('cdDisc', oneOf('none', 'audioCd', 'dataCd'), 'none', 'EC 49'),
    state('usbSockets', { type: 'sockets' }, { A: false, B: false }, 'EC 64'),
    // Settings > Clock > Adjust Time: the difference of the unit's clock from the host's, in seconds.
    state(
        'clockOffsetSeconds',
        int(-2147483648, 2147483647),
        0,
        'EC 88, EC 92: the real unit keeps a clock set by hand in its RTC'
    )
];
const TABLE = ROWS;

// The kind of a row, with its checker.
function check(row, value) {
    return KINDS[row.kind.type].check(row.kind, value);
}

module.exports = {
    TABLE,
    GROUPS,
    KINDS,
    LANGUAGE_BY_REGION,
    FALLBACK_LANGUAGE,
    languageFor,
    check
};
