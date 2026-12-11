const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const logger = require('../../logger');

// Under `node --test` the test files run in parallel processes, and many of them save
// settings. Each process therefore gets its own file in the temp directory, so the tests
// never touch (or race on) the real data/user-settings.json. The directory is made on the
// first save only (most test processes never save), and removed when the process exits.
const testSettingsDir = process.env.NODE_TEST_CONTEXT
    ? path.join(os.tmpdir(), `mzd-emu-test-${process.pid}-${crypto.randomUUID()}`)
    : null;

function userSettingsFile() {
    if (process.env.MZD_USER_SETTINGS) {
        return process.env.MZD_USER_SETTINGS;
    }
    if (testSettingsDir) {
        return path.join(testSettingsDir, 'user-settings.json');
    }
    return path.join(__dirname, '..', '..', 'data/user-settings.json');
}

const USER_SETTINGS_FILE = userSettingsFile();

function ensureTestSettingsDir() {
    if (!testSettingsDir || path.dirname(USER_SETTINGS_FILE) !== testSettingsDir) {
        return;
    }
    if (!fs.existsSync(testSettingsDir)) {
        // Not recursive: the name is new, so an existing directory means someone else made it.
        fs.mkdirSync(testSettingsDir, { mode: 0o700 });
        process.on('exit', () => fs.rmSync(testSettingsDir, { recursive: true, force: true }));
    }
}

function loadUserSettings() {
    try {
        return JSON.parse(fs.readFileSync(USER_SETTINGS_FILE, 'utf8'));
    } catch (e) {
        if (e.code !== 'ENOENT') {
            logger.warn(
                'settings',
                'data/user-settings.json could not be read (%s), falling back to defaults',
                e.message
            );
        }
        return {};
    }
}

function saveUserSettings() {
    // Save only user-editable fields. The vehicle stays in the vehicle profile.
    const toSave = {
        keyboardLanguage: settings.currentSettings.keyboardLanguage,
        timeFormat: settings.currentSettings.timeFormat,
        temperatureUnit: settings.currentSettings.temperatureUnit,
        distanceUnit: settings.currentSettings.distanceUnit,
        languageId: settings.currentLanguageId,
        hudHeight: settings.currentSettings.hudHeight,
        hudBrightnessControl: settings.currentSettings.hudBrightnessControl,
        hudBrightness: settings.currentSettings.hudBrightness,
        hudCalibration: settings.currentSettings.hudCalibration,
        hudRotation: settings.currentSettings.hudRotation,
        hudNavigation: settings.currentSettings.hudNavigation,
        hudDisplay: settings.currentSettings.hudDisplay,
        hudStreetInformation: settings.currentSettings.hudStreetInformation,
        hudNavigationScreen: settings.currentSettings.hudNavigationScreen,
        doorLockAT6Mode: settings.currentSettings.doorLockAT6Mode,
        keylessLockBeepVol: settings.currentSettings.keylessLockBeepVol,
        doorRelockTimer: settings.currentSettings.doorRelockTimer,
        unlockMode: settings.currentSettings.unlockMode,
        walkAwayLock: settings.currentSettings.walkAwayLock,
        handsFreeLiftgate: settings.currentSettings.handsFreeLiftgate,
        speedAlarmOnOff: settings.currentSettings.speedAlarmOnOff,
        speedAlarmValue: settings.currentSettings.speedAlarmValue,
        autoWiper: settings.currentSettings.autoWiper,
        threeFlashTurnSignal: settings.currentSettings.threeFlashTurnSignal,
        turnSignalIndicatorVolume: settings.currentSettings.turnSignalIndicatorVolume,
        lightingInteriorBrightness: settings.currentSettings.lightingInteriorBrightness,
        lightingInteriorTimeoutDoorOpen: settings.currentSettings.lightingInteriorTimeoutDoorOpen,
        lightingInteriorTimeoutDoorClosed:
            settings.currentSettings.lightingInteriorTimeoutDoorClosed,
        lightingHighBeamControl: settings.currentSettings.lightingHighBeamControl,
        lightingAfs: settings.currentSettings.lightingAfs,
        lightingHeadlightOnWarning: settings.currentSettings.lightingHeadlightOnWarning,
        lightingHeadlightOffTimer: settings.currentSettings.lightingHeadlightOffTimer,
        lightingComingHome: settings.currentSettings.lightingComingHome,
        lightingLeavingHome: settings.currentSettings.lightingLeavingHome,
        lightingDaytimeRunningLights: settings.currentSettings.lightingDaytimeRunningLights,
        lightingAutoHeadlightSensitivity: settings.currentSettings.lightingAutoHeadlightSensitivity,
        displayDayNightMode: settings.currentSettings.displayDayNightMode,
        displayBrightness: settings.currentSettings.displayBrightness,
        displayContrast: settings.currentSettings.displayContrast,
        gpsSync: settings.currentSettings.gpsSync,
        timeZoneIndex: settings.currentSettings.timeZoneIndex,
        daylightSavingTime: settings.currentSettings.daylightSavingTime,
        clockOffsetSeconds: settings.currentSettings.clockOffsetSeconds,
        drssMode: settings.currentSettings.drssMode,
        drssDistance: settings.currentSettings.drssDistance,
        sbsMode: settings.currentSettings.sbsMode,
        sbsDistance: settings.currentSettings.sbsDistance,
        sbsBuzzerVolume: settings.currentSettings.sbsBuzzerVolume,
        scbsMode: settings.currentSettings.scbsMode,
        fowMode: settings.currentSettings.fowMode,
        fowDistance: settings.currentSettings.fowDistance,
        fowBuzzerVolume: settings.currentSettings.fowBuzzerVolume,
        bsmSystem: settings.currentSettings.bsmSystem,
        bsmBuzzerVolume: settings.currentSettings.bsmBuzzerVolume,
        ldwsTiming: settings.currentSettings.ldwsTiming,
        ldwsWarning: settings.currentSettings.ldwsWarning,
        ldwsSound: settings.currentSettings.ldwsSound,
        ldwsSoundVolume: settings.currentSettings.ldwsSoundVolume,
        lasIntervention: settings.currentSettings.lasIntervention,
        lasAlert: settings.currentSettings.lasAlert,
        mrccDistanceControl: settings.currentSettings.mrccDistanceControl,
        driverAttentionAlert: settings.currentSettings.driverAttentionAlert,
        parkingSensor: settings.currentSettings.parkingSensor,
        speedLimitCaution: settings.currentSettings.speedLimitCaution,
        cautionSpeed: settings.currentSettings.cautionSpeed,
        speedLimitHud: settings.currentSettings.speedLimitHud,
        speedLimitCenter: settings.currentSettings.speedLimitCenter,
        tvmAutoViewStart: settings.currentSettings.tvmAutoViewStart,
        tvmVehiclePathLine: settings.currentSettings.tvmVehiclePathLine,
        tvmFrontViewDisplay: settings.currentSettings.tvmFrontViewDisplay,
        bluetooth: settings.currentSettings.bluetooth,
        wifiMode: settings.currentSettings.wifiMode,
        schedMaintSetting: settings.currentSettings.schedMaintSetting,
        schedMaintDistance: settings.currentSettings.schedMaintDistance,
        schedMaintTime: settings.currentSettings.schedMaintTime,
        tireRotationSetting: settings.currentSettings.tireRotationSetting,
        tireRotationDistance: settings.currentSettings.tireRotationDistance,
        oilMaintSetting: settings.currentSettings.oilMaintSetting,
        oilMaintDistance: settings.currentSettings.oilMaintDistance,
        soundBass: settings.currentSettings.soundBass,
        soundTreble: settings.currentSettings.soundTreble,
        soundFade: settings.currentSettings.soundFade,
        soundBalance: settings.currentSettings.soundBalance,
        soundAutoVolume: settings.currentSettings.soundAutoVolume,
        soundGuidanceVol: settings.currentSettings.soundGuidanceVol,
        soundCenterPoint: settings.currentSettings.soundCenterPoint,
        soundAudioPilot: settings.currentSettings.soundAudioPilot,
        soundBeep: settings.currentSettings.soundBeep,
        lastAudioSources: settings.currentSettings.lastAudioSources,
        fmFreq: settings.currentSettings.fmFreq,
        amFreq: settings.currentSettings.amFreq,
        radioBand: settings.currentSettings.radioBand,
        amAutoMemory: settings.currentSettings.amAutoMemory,
        cdDisc: settings.currentSettings.cdDisc,
        usbSockets: settings.currentSettings.usbSockets
    };
    try {
        const previousSettings = loadUserSettings();
        const changedFields = Object.keys(toSave).filter(
            (fieldName) =>
                JSON.stringify(previousSettings[fieldName]) !== JSON.stringify(toSave[fieldName])
        );
        // Write a temporary file and rename it, so a reader (or a crash) never sees a half-written
        // file: rename replaces the old file in one step.
        ensureTestSettingsDir();
        const tempFile = USER_SETTINGS_FILE + '.tmp';
        fs.writeFileSync(tempFile, JSON.stringify(toSave, null, 2));
        fs.renameSync(tempFile, USER_SETTINGS_FILE);
        if (changedFields.length > 0) {
            const changes = changedFields.map(
                (fieldName) => `${fieldName}=${JSON.stringify(toSave[fieldName])}`
            );
            logger.success('settings', 'saved %s', changes.join(', '));
        } else {
            logger.debug('settings', 'saved, nothing changed');
        }
    } catch (e) {
        logger.error('settings', 'Could not save user settings: %s', e.message);
    }
}

// ---------------------------------------------------------------------------
// DEFAULT_SETTINGS / currentSettings
// ---------------------------------------------------------------------------
// GuiFramework._getStartupSettings() (GuiFramework.js) sends Global.GetStartupSettings
// and then waits up to 20 seconds for the real "syssettings" MMUI app to report region,
// language, keyboard language, time format, temperature/distance units and vehicle type
// (via Localization.js setters). Only once ALL of them are set does
// Localization._tryInitGui() call framework.initGui() early; otherwise GUI just sits on
// a blank/partial screen until the 20s timeout fires and GuiFramework fills in its own
// hardcoded defaults.
//
// Real MMUI would push these values through actual "msg"/uiaId:"syssettings" frames
// (see syssettingsApp.js's _messageTable: "Region", "KeyboardLanguage", "TimeFormat",
// "Temperature", "Distance", "VehicleType"). We emulate exactly that (see
// startup.js's sendStartupSettings()) instead of waiting out the timeout.
//
// DEFAULT_SETTINGS is the "factory defaults" layer - a plain constant, never mutated at
// runtime. currentSettings is what's actually sent/used; it starts as a copy of
// DEFAULT_SETTINGS with anything found in data/user-settings.json (see the persistence
// block above) overlaid on top, so a value the user changed on a previous run survives
// a restart of this server, while anything never explicitly changed keeps falling back
// to the hardcoded default. Edit DEFAULT_SETTINGS to change what a fresh/reset
// environment boots with - only the listed enum values are recognized by the GUI (see
// Localization.js validation / GuiFramework.js defaults).
//
// NOTE: Language is intentionally kept separate from this object (see currentLanguageId
// below) even though it IS restored at boot now, same as everything here - see the
// "LanguageSupported" comment inside startup.js's sendStartupSettings() for the
// (surprisingly non-obvious) native mechanism that makes that possible.
const DEFAULT_SETTINGS = {
    // Not strictly validated by the GUI - any non-empty string is accepted - but the
    // real values MMUI sends are keys of syssettingsApp.js's KEYBOARD_LANG_CODES
    // table, e.g.: "LANGS_KB_US_ENGLISH" | "LANGS_KB_RU_RUSSIAN" | "LANGS_KB_UK_ENGLISH" |
    // "LANGS_KB_DE_GERMAN" | "LANGS_KB_FR_FRENCH" | ... (see that table for the full list).
    keyboardLanguage: 'LANGS_KB_US_ENGLISH',

    // One of: "hrs12" | "hrs24" (syssettingsApp.js's _TimeFormatMsgHandler normalizes
    // both "hrs12"/"12hrs" and "hrs24"/"24hrs", but "hrsNN" is the wire format MMUI uses)
    timeFormat: 'hrs12',

    // One of: "Fahrenheit" | "Celsius"
    temperatureUnit: 'Fahrenheit',

    // One of: "Miles" | "Kilometers"
    distanceUnit: 'Miles',
    displayDayNightMode: 'Auto',
    displayBrightness: 0,
    displayContrast: 0,

    // Settings -> Clock. Matches syssettingsApp.js's own hardcoded field defaults
    // (this._cachedGPSSync/_cachedTimeZoneIndex/_cachedDayLightSavingsTime in its
    // constructor) so a fresh/reset environment boots identical to real firmware.
    // One of: "On" | "Off". GPS Sync uses the vehicle's GPS/nav fix to keep the clock
    // (and, if navigation hardware is present, the time zone/DST) in sync automatically;
    // while "On", "Adjust Time" is disabled (see syssettingsApp.js's
    // _EnableDisableClockTabItemsOnGpsSyncStatus).
    gpsSync: 'Off',

    // Index 34 is "UTC Coordinated Universal Time" in the firmware timezone list.
    timeZoneIndex: 34,

    // One of: "On" | "Off". Only shown as a Clock Tab list item at all when
    // the region is Region_Europe, Region_NorthAmerica or Region_4A (client-
    // side gate in syssettingsApp.js's _populateListCtrl "ClockTab" case) - hidden
    // entirely for Region_Japan/Region_ChinaTaiwan. Sending this value is harmless even
    // when the item is hidden (the GUI simply ignores it).
    daylightSavingTime: 'Off',

    // Manual clock adjustment offset (seconds) applied on top of the real wall-clock
    // time when reporting "SendCurrentTimeEpoch" (see startup.js's
    // sendCurrentTimeEpoch()). Sent to us by the "Adjust Time" screen's
    // ClockSettings2Ctrl as an absolute epoch (params.payload.u32TimestampSec) every
    // time the driver nudges hours/minutes there; we store the delta from the real
    // clock instead of the absolute value so it keeps applying correctly as real time
    // advances. 0 = clock matches the host machine's real time.
    clockOffsetSeconds: 0,

    hudHeight: 0,
    hudBrightnessControl: 1,
    hudBrightness: 0,
    hudCalibration: 0,
    hudRotation: 0,
    hudNavigation: 2,
    hudDisplay: 1,
    hudStreetInformation: 'Street_Always',
    hudNavigationScreen: 'Navigation_Maneuver',

    // Settings -> Vehicle -> Door Lock. Matches vehsettingsApp.js's own hardcoded
    // field defaults for the AT6 (6-speed automatic) variant, which is the only door
    // lock mode variant that the vehicle profile reports as installed when it lists the
    // equipment item AutoDoorLockAT6 (the AT and MT variants are the items AutoDoorLockAT and
    // AutoDoorLockMT).
    doorLockAT6Mode: 'AT6_Off', // one of the AT6_* strings, see _DoorLockModeAutoTransmission6CtxtDataList
    keylessLockBeepVol: 'KBV_Middle', // KBV_Big | KBV_Middle | KBV_Small | KBV_Off
    doorRelockTimer: 'Door_Relock_60_Sec', // Door_Relock_90_Sec | _60_Sec | _30_Sec
    unlockMode: 'Unlock_DriverSeat', // Unlock_AllSeat | Unlock_DriverSeat
    walkAwayLock: 'WalkAwayLock_Off', // WalkAwayLock_On | WalkAwayLock_Off
    handsFreeLiftgate: 'HandsFreeLiftgate_Off', // HandsFreeLiftgate_On | _Off

    // Settings -> Vehicle -> Speed Alarm. On real hardware this whole feature is
    // actually driven by a CAN signal (evData 1 = off, 2..51 = on with that speed as
    // the threshold - see vehsettingsApp.js's (client) _GoToSettingsMsgHandler for the
    // exact boundary-clamping rules per distance unit) rather than anything the GUI
    // itself persists, but since we have no real instrument cluster to query, we keep
    // it here like any other user-settable value.
    speedAlarmOnOff: 'SpeedAlarm_Off', // SpeedAlarm_On | SpeedAlarm_Off
    // Client clamps this per distance unit: for km/h anything <=30 is shown/treated as
    // 30 (max 250), for mph anything <=20 is shown/treated as 20 (max 150). 30 is the
    // real minimum threshold on km/h cars (the default here), so keep it at 30, not 20.
    speedAlarmValue: 30, // km/h or mph threshold, depending on distanceUnit

    // Settings -> Vehicle -> Auto Wiper / Rain Sensing Wiper. The GUI names the MMUI
    // events "RainSensingWiper" even though the visible row label is "AutoWiper".
    autoWiper: 'RSW_Off', // RSW_On | RSW_Off

    // Settings -> Vehicle -> Указатель поворота (Turn). Matches vehsettingsApp.js's
    // (client) own hardcoded field defaults at cold boot (this._cachedSafety_
    // 3flashTurnSignal = "Three_Flash_Off", this._cachedSafety_TurnSignalIndicatorVolume
    // = "Turn_Volume_Small"). Both items only show up at all when their matching
    // *_Installed flag (ThreeFlash_Installed / TurnSignalVolume_Installed, the
    // equipment items ThreeFlash and TurnSignalVolume of the vehicle profile) is 1 - if BOTH are 0, the whole "Указатель поворота" entry
    // disappears from Settings -> Vehicle entirely (see getTrueCountsVehicleTab() in
    // the real firmware).
    threeFlashTurnSignal: 'Three_Flash_Off', // Three_Flash_On | Three_Flash_Off
    turnSignalIndicatorVolume: 'Turn_Volume_Small', // Turn_Volume_Big | Turn_Volume_Small

    // Settings -> Vehicle -> Освещение (Lighting). Defaults mirror the firmware
    // constructor's cached values; visibility is controlled separately by
    // the Lighting *_Installed flags of the vehicle profile.
    lightingInteriorBrightness: 'ILB_Medium', // ILB_Bright | ILB_Medium | ILB_Dark | ILB_Off
    lightingInteriorTimeoutDoorOpen: 'ILTDO_10_Min', // ILTDO_60_Min | ILTDO_30_Min | ILTDO_10_Min
    lightingInteriorTimeoutDoorClosed: 'ILTDC_7_5_Sec', // ILTDC_60_Sec | ILTDC_30_Sec | ILTDC_15_Sec | ILTDC_7_5_Sec
    lightingHighBeamControl: 'HBC_Off', // HBC_On | HBC_Off; AHBC uses the same Set/GetHBC value
    lightingAfs: 'AFS_Off', // AFS_On | AFS_Off
    lightingHeadlightOnWarning: 'HOW_Off', // HOW_Big | HOW_Small | HOW_Off
    lightingHeadlightOffTimer: 'HOT_OFF', // HOT_120_Sec | HOT_90_Sec | HOT_60_Sec | HOT_30_Sec | HOT_OFF
    lightingComingHome: 'CHL_OFF', // CHL_120_SEC | CHL_90_SEC | CHL_60_SEC | CHL_30_SEC | CHL_OFF
    lightingLeavingHome: 'LHL_Off', // LHL_On | LHL_Off
    lightingDaytimeRunningLights: 'DRL_Off', // DRL_On | DRL_Off
    lightingAutoHeadlightSensitivity: 'AHS_Standard', // AHS_Extra_High | AHS_High | AHS_Standard | AHS_Low | AHS_Extra_Low

    // Settings -> Safety. Real firmware defaults match the GUI's own cached values at
    // cold boot: DRSS/SBS/SCBS/FOW are all off by default, with short warning distance
    // and no alarm volume until the driver changes them.
    drssMode: 'DRSS_Off',
    drssDistance: 'DRSS_Distance_Short',
    sbsMode: 'SBS_Off',
    sbsDistance: 'SBS_Distance_Short',
    sbsBuzzerVolume: 'SBS_Vol_No_Alarm',
    scbsMode: 'SCBS_Off',
    fowMode: 'FOW_Off',
    fowDistance: 'FOW_Distance_Short',
    fowBuzzerVolume: 'FOW_Vol_No_Alarm',
    bsmSystem: 'BSM_On',
    bsmBuzzerVolume: 'BSM_Vol_No_Alarm',
    ldwsTiming: 'LDWS_Timing_Online',
    ldwsWarning: 'LDWS_Warning_Rare',
    ldwsSound: 'LDWS_Sound_Buzzer',
    ldwsSoundVolume: 'LDWS_Vol_High',
    lasIntervention: 'LAS_Intervention_Off',
    lasAlert: 'LAS_Alert_Off',
    mrccDistanceControl: 'MRCCDistanceControl_Off',
    driverAttentionAlert: 'DA_Off',
    parkingSensor: 'Off',
    speedLimitCaution: 'SLC_Sign',
    cautionSpeed: 'SLCS_0',
    speedLimitHud: 'SLS_HUD_On',
    speedLimitCenter: 'SLS_Center_On',
    tvmAutoViewStart: 'On',
    tvmVehiclePathLine: 'On',
    tvmFrontViewDisplay: 'Off',

    // Settings -> Devices.
    // Bluetooth is always visible in DevicesTab; this value is the on/off checkbox
    // state inside the btpairing/BTConnectionManager screen. 0/1/2 Wi-Fi modes match
    // netmgmtApp.js's NETMGMT_WIFI_Mode enum: disabled/client/access point.
    bluetooth: 'On',
    wifiMode: 0,

    // Applications -> Vehicle Status Monitor -> Maintenance.
    // EU/J78A GUI displays the main list as:
    //   Плановое ТО         Выкл.
    //   Перестановка колес  Выкл.
    //   Замена масла        3700 км
    // Oil change "Настройка интервала" is an on/off checkbox in the user's car
    // (firmware Oil_setting_disp=Manual_Only), not the Flexible/Fixed/Off submenu.
    // "Off" rows remain navigable and are not hidden/disabled.
    schedMaintSetting: 'Off', // On | Off
    schedMaintDistance: 15000, // km
    schedMaintTime: 360, // days; GUI turns >=30 into months on detail screen
    tireRotationSetting: 'Off', // On | Off
    tireRotationDistance: 10000, // km
    oilMaintSetting: 'On', // On | Off in Manual_Only mode; Flexible | Fixed | Off in AutoAndManual mode
    oilMaintDistance: 3700, // km

    // Settings -> Sound. Matches audiosettingsApp.js's own hardcoded field defaults
    // (this._cachedBassValue/_cachedTrebleValue/_cachedFaderValue/_cachedBalanceValue/
    // _cachedAutoVolume all default to 0; this._cachedGuidanceVolValue defaults to 30;
    // this._centerPointValue/_audioPilotValue/_BeepValue all default to 2, i.e. "Off")
    // so a fresh/reset environment boots identical to real firmware. Which of these
    // items the GUI actually shows (and whether "Auto Volume" or "Center Point"/"Audio
    // Pilot" appear at all) depends on the vehicle model and
    // the Bose signal of the vehicle profile - see SOUND.md for the full breakdown of the three possible
    // item lists.
    soundBass: 0, // range -6..+6
    soundTreble: 0, // range -6..+6
    soundFade: 0, // range -8..+8 (Front/Back)
    soundBalance: 0, // range -8..+8 (Left/Right)
    soundAutoVolume: 0, // range 0..7, only shown when the vehicle has no Bose
    soundGuidanceVol: 30, // range 0..63 (navigation voice guidance volume)

    // One of: "On" | "Off". "Center Point" only shown when the vehicle has Bose
    // AND the model is not one of the J03*/J12* families (see SOUND.md).
    soundCenterPoint: 'Off',

    // One of: "On" | "Off". "Audio Pilot" only shown when the vehicle has Bose
    // (any model except J03*). Labeled "AudioPilotJPN" instead of "AudioPilot"
    // when the region is Region_Japan (label only, same setting/value).
    soundAudioPilot: 'Off',

    // One of: "On" | "Off". Always shown regardless of vehicleType/Bose.
    soundBeep: 'Off',

    // The audio sources the head unit remembers, [active, previous, broadcast]: the real
    // VBS_AM_SetLastMode(activeSource, prevSource, broadcastSource), see audioSourceManager.js.
    // The key is the emulator's own (the car keeps this in the audio manager, not in a file the
    // owner can see; emulator choice, EC 33). The default is the firmware's default source.
    lastAudioSources: ['fmradio', 'fmradio', 'fmradio'],

    // What the radio remembers (services/tuner.js). The names are the emulator's own (EC 1); the values
    // are the ones of the registry file jci/settings/configurations/blm_radio-system.xml: FMFreq 87.7
    // (MHz), AMFreq 530 (kHz), Band 2 (FM in the native enum, here the name).
    fmFreq: 87.7,
    amFreq: 530,
    radioBand: 'FM',
    // The AM Auto Memory list in kHz (the radio database of the car, /data/radio/radio_database, keeps
    // it; the key is the emulator's own, EC 45). Empty until the first update.
    amAutoMemory: [],

    // The disc the user wants in the CD drive: 'none' or 'audioCd' (services/discDrive.js, EC 49). The
    // real unit keeps the disc over a restart of the car; the key is the emulator's own.
    cdDisc: 'none',

    // Whether the fixed stick of each USB socket is plugged in (services/usbPorts.js, EC 64). The real
    // stick stays in the socket over a restart of the car; the key is the emulator's own. Replaced as a
    // whole, never changed in place. An older file held the name of the stick (or null): any truthy
    // value reads as plugged.
    usbSockets: { A: false, B: false }
};

// Tracks which language the GUI currently believes is active (as a "LANGS_XX_..." ID,
// see syssettingsApp.js's hardcoded _cachedLanguagesList for the full set of ~42 IDs).
// Defaults to Localization.js's own default ("en_US" -> LANGS_US_ENGLISH is the first
// entry in that list, matching what the GUI boots with before any language message is
// ever sent) unless overridden by a previously saved data/user-settings.json. Updated by
// syssettingsApp.js whenever "SelectLanguageConf"/"SetLanguage" confirms a new language,
// and read both by "SelectChangeLanguage" (to tell the GUI which entry in the Choose
// Language list should show as currently selected/checked) and by startup.js's
// sendStartupSettings() (to actually restore this language's dictionaries at boot - see
// the "LanguageSupported" comment there for how/why that works).
const settings = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    USER_SETTINGS_FILE: USER_SETTINGS_FILE,
    // currentSettings = DEFAULT_SETTINGS with any saved data/user-settings.json values on
    // top. The vehicle (region, model, HUD, ...) is not a user setting: it comes from the vehicle
    // profile, see services/vehicleState.js.
    currentSettings: Object.assign({}, DEFAULT_SETTINGS, loadUserSettings()),
    currentLanguageId: loadUserSettings().languageId || 'LANGS_US_ENGLISH',
    saveUserSettings: saveUserSettings
};

module.exports = settings;
