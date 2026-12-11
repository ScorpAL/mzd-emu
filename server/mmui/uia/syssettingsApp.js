const protocol = require('../protocol');
const sendContextChange = protocol.sendContextChange;
const navigationState = require('../state/navigationState');
const settings = require('../services/settings');
const vehicleState = require('../services/vehicleState');
const temperatureService = require('../services/temperatureService');
const logger = require('../../logger');

// Dialog state of this application (what the shared Global.Yes / Global.No answer, see commonApp.js).
const dialogs = {
    languageConfActive: false,
    pendingLanguageId: null,
    factoryResetConfirmActive: false,
    factoryResetProgressActive: false,
    displayResetConfirmActive: false,
    displayResetProgressActive: false
};

// Stage the selected language until the confirmation dialog is accepted.
function handleSelectLanguageConf(ws, params) {
    if (params && params.payload && params.payload.languageID) {
        dialogs.pendingLanguageId = params.payload.languageID;
        dialogs.languageConfActive = true;
        sendContextChange(ws, 'syssettings', 'LanguageConf', {
            payload: { languageID: dialogs.pendingLanguageId }
        });
    }
}

// The progress context is transient; real hardware uses it to load dictionaries.
function handleSetLanguage(ws, params) {
    if (params && params.payload && params.payload.languageID) {
        dialogs.languageConfActive = false;
        dialogs.pendingLanguageId = params.payload.languageID;
        sendContextChange(ws, 'syssettings', 'LanguageChangeProgress', undefined, undefined, true);

        (function (ws, newLanguageId) {
            setTimeout(function () {
                settings.currentLanguageId = newLanguageId;
                settings.saveUserSettings();

                const languageChangedMsg = JSON.stringify({
                    msgType: 'msg',
                    uiaId: 'syssettings',
                    msgId: 'LanguageChanged',
                    params: { payload: { newLanguage: newLanguageId } }
                });
                ws.send(languageChangedMsg);
                logger.debug('syssettings', 'Sent language change');

                // Re-display the list without pushing another stack entry.
                if (navigationState.goBackStack.length > 1) {
                    navigationState.goBackStack.pop();
                    const context =
                        navigationState.goBackStack[navigationState.goBackStack.length - 1];
                    const languageSupportedMsg = JSON.stringify({
                        msgType: 'msg',
                        uiaId: 'syssettings',
                        msgId: 'LanguageSupported',
                        params: {
                            payload: {
                                languageName: {
                                    languageID: settings.currentLanguageId,
                                    vrSupport: false,
                                    ttsSupport: true
                                }
                            }
                        }
                    });
                    ws.send(languageSupportedMsg);
                    logger.debug('syssettings', 'Sent language supported state');
                    sendContextChange(
                        ws,
                        context.uiaId,
                        context.ctxtId,
                        context.params,
                        context.contextSeq,
                        true
                    );
                }
                dialogs.pendingLanguageId = null;
            }, 900);
        })(ws, dialogs.pendingLanguageId);
    }
}

// Global.No dismisses the dialog without changing the active language.
function handleLanguageConfNo(ws) {
    dialogs.languageConfActive = false;
    dialogs.pendingLanguageId = null;
    if (navigationState.goBackStack.length > 1) {
        navigationState.goBackStack.pop();
        const context = navigationState.goBackStack[navigationState.goBackStack.length - 1];
        sendContextChange(
            ws,
            context.uiaId,
            context.ctxtId,
            context.params,
            context.contextSeq,
            true
        );
    }
}

// Settings -> System -> Time Format ("12h"/"24h" toggle). syssettingsApp.js already
// switches the clock's own display locally (framework.localize.setTimeFormat(...))
// before sending this - it's just telling MMUI to persist the choice (see its
// "_cachedTimeFormat" field). No response is expected back. params.payload.formatTime
// is "hrs12" or "hrs24".
function handleSetTimeFormat(params) {
    if (params && params.payload && params.payload.formatTime) {
        settings.currentSettings.timeFormat = params.payload.formatTime;
        settings.saveUserSettings(); // persist so the chosen clock format survives a server restart
    }
}

// Settings -> System -> Temperature ("Fahrenheit"/"Celsius" toggle). Same pattern as
// handleSetTimeFormat() above: syssettingsApp.js's "SetUnitsTemperature" case already
// updates its own local display (this._cachedTemperature, via
// framework.localize.setTemperatureUnit()) before calling framework.sendEventToMmui() -
// this handler only needs to persist the choice so it survives a server restart. No
// response is expected back. params.payload.unitsTemperature is "Fahrenheit" or
// "Celsius" (see that GUI file's "SetUnitsTemperature" case for the exact payload shape).
function handleSetUnitsTemperature(params) {
    if (params && params.payload && params.payload.unitsTemperature) {
        settings.currentSettings.temperatureUnit = params.payload.unitsTemperature;
        settings.saveUserSettings(); // persist so the chosen temperature unit survives a server restart
    }
}

// Settings -> System -> Distance ("Miles"/"Kilometers" toggle). Mirrors
// handleSetUnitsTemperature() above - see that comment for the shared reasoning.
// params.payload.unitsDistance is "Miles" or "Kilometers".
function sendDisplayState(ws) {
    const values = settings.currentSettings;
    [
        ['DayNightMode', { dayNightSetting: values.displayDayNightMode }],
        ['Brightness', { brightnessSetting: values.displayBrightness }],
        ['Contrast', { ContrastSetting: values.displayContrast }],
        ['DisplayOverTemperature', { displayOverTemperature: temperatureService.isOver() }]
    ].forEach(function (entry) {
        ws.send(
            JSON.stringify({
                msgType: 'msg',
                uiaId: 'syssettings',
                msgId: entry[0],
                params: { payload: entry[1] }
            })
        );
    });
}

function handleSetDisplayDayNight(params) {
    if (params && params.payload && params.payload.displayDayNightAuto) {
        settings.currentSettings.displayDayNightMode = params.payload.displayDayNightAuto;
        settings.saveUserSettings();
    }
}

function handleSetDisplayBrightness(params) {
    if (params && params.payload && params.payload.brightnessValue != null) {
        settings.currentSettings.displayBrightness = params.payload.brightnessValue;
        settings.saveUserSettings();
    }
}

function handleSetDisplayContrast(params) {
    if (params && params.payload && params.payload.ContrastValue != null) {
        settings.currentSettings.displayContrast = params.payload.ContrastValue;
        settings.saveUserSettings();
    }
}

function handleDisplayReset(ws) {
    dialogs.displayResetConfirmActive = true;
    sendContextChange(ws, 'syssettings', 'DisplaySettingsReset');
}

function handleDisplayResetNo(ws) {
    dialogs.displayResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleDisplayResetYes(ws) {
    dialogs.displayResetConfirmActive = false;
    dialogs.displayResetProgressActive = true;
    settings.resetGroup('display');
    settings.saveUserSettings();
    sendDisplayState(ws);
    sendContextChange(
        ws,
        'syssettings',
        'DisplaySettingsResetProgress',
        undefined,
        undefined,
        true
    );
    dialogs.displayResetProgressActive = false;
    returnToPreviousContext(ws);
}

function returnToPreviousContext(ws) {
    if (navigationState.goBackStack.length > 1) {
        navigationState.goBackStack.pop();
        const context = navigationState.goBackStack[navigationState.goBackStack.length - 1];
        sendContextChange(
            ws,
            context.uiaId,
            context.ctxtId,
            context.params,
            context.contextSeq,
            true
        );
    }
}

function handleSetUnitsDistance(params) {
    if (params && params.payload && params.payload.unitsDistance) {
        settings.currentSettings.distanceUnit = params.payload.unitsDistance;
        settings.saveUserSettings();
    }
}

// Send cached clock settings and navigation availability at startup.
function sendClockState(ws) {
    const values = settings.currentSettings;
    const naviStatus = vehicleState.current().profile.headUnit.navigationCard
        ? 'Available'
        : 'Unavailable';
    [
        ['GPSSync', { enableGpsSync: values.gpsSync }],
        ['TimeZone', { timeZone: values.timeZoneIndex }],
        ['DayLightSavingsTime', { dst: values.daylightSavingTime }],
        ['NaviStatus', { NaviStatus: naviStatus }]
    ].forEach(function (entry) {
        ws.send(
            JSON.stringify({
                msgType: 'msg',
                uiaId: 'syssettings',
                msgId: entry[0],
                params: { payload: entry[1] }
            })
        );
    });
}

// Send device capability state before the Devices tab opens.
function sendDevicesState(ws) {
    const { profile, derived } = vehicleState.current();
    const { phone } = profile.signals;
    const headUnit = derived.headUnit;
    const onOff = (value) => (value ? 'On' : 'Off');
    // The car sends both availability messages with one value (reference, hub schemes).
    const projection = onOff(headUnit.carPlayAndroidAutoAvailable);
    [
        ['AppleCarPlayAvailable', { enable: projection }],
        ['AppleWirelessCarPlayAvailable', { enable: onOff(headUnit.wirelessCarPlayAvailable) }],
        ['AppleCarPlayConnection', { enable: onOff(phone.carPlayConnected) }],
        ['AppleCarPlaySettings', { enable: onOff(phone.carPlaySettings) }],
        ['AndroidAutoAvailable', { enable: projection }],
        ['AndroidAutoConnection', { enable: onOff(phone.androidAutoConnected) }],
        ['AndroidAutoSettings', { enable: onOff(phone.androidAutoSettings) }]
    ].forEach(function (entry) {
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: 'syssettings',
            msgId: entry[0],
            params: { payload: entry[1] }
        });
        ws.send(msg);
        logger.debug('syssettings', 'Sent device state');
    });
}

function handleSetGpsSync(params) {
    if (params && params.payload && params.payload.enableGpsSync) {
        settings.currentSettings.gpsSync = params.payload.enableGpsSync;
        settings.saveUserSettings();
    }
}

function handleSetTimeZone(params) {
    if (params && params.payload && params.payload.timeZone != null) {
        settings.currentSettings.timeZoneIndex = params.payload.timeZone;
        settings.saveUserSettings();
    }
}

function handleSetDaylightSavingTime(params) {
    if (params && params.payload && params.payload.enable) {
        settings.currentSettings.daylightSavingTime = params.payload.enable;
        settings.saveUserSettings();
    }
}

function handleSetTime(params) {
    if (params && params.payload && params.payload.u32TimestampSec != null) {
        settings.currentSettings.clockOffsetSeconds =
            params.payload.u32TimestampSec - Math.round(Date.now() / 1000);
        settings.saveUserSettings();
    }
}

// Open the language list and report the active language.
function handleSelectChangeLanguage(ws, uiaId) {
    sendContextChange(ws, uiaId, 'ChangeLanguage');
    const languageSupportedMsg = JSON.stringify({
        msgType: 'msg',
        uiaId: uiaId,
        msgId: 'LanguageSupported',
        params: {
            payload: {
                languageName: {
                    languageID: settings.currentLanguageId,
                    vrSupport: false,
                    ttsSupport: true
                }
            }
        }
    });
    ws.send(languageSupportedMsg);
    logger.debug('syssettings', 'Sent language supported state');
}

// Settings -> System -> About -> "Agreements and Disclaimers". This used to fall
// through to the generic "Select..." handler (see dispatcher.js's default case), which
// derives the ctxtId by stripping the "Select" prefix off the eventId - giving
// "AgreementsAndDisclaimers". But syssettingsApp.js's _contextTable actually names this
// context "AgreementsDisclaimers" (no "And"!) - see that file's "AgreementsDisclaimers"
// : { ... "scrollDetailBodyPath" : ".../legalDisclosure.js" ... entry. Sending ctxtChg
// to the wrong/nonexistent name left the GUI stuck on the About screen forever. The
// screen's content (3rd-party license text) is entirely local to legalDisclosure.js -
// no MMUI data needed, just the right name.
function handleSelectAgreementsAndDisclaimers(ws, uiaId) {
    sendContextChange(ws, uiaId, 'AgreementsDisclaimers');
}

// Open the factory-reset confirmation dialog.
function handleSelectFactoryReset(ws, uiaId) {
    sendContextChange(ws, uiaId, 'FactoryResetConfirm');
    dialogs.factoryResetConfirmActive = true;
}

// "FactoryResetConfirm"'s "No" button - forwards the literal "Global.No" appData to
// uiaId "common" (see this file's _dialogDefaultSelectCallback, `case
// "FactoryResetConfirm":` branch - it sends whatever appData the button had,
// unconditionally). Just dismiss back to the System settings tab underneath, same as a
// "Global.GoBack", without doing anything else.
function handleFactoryResetNo(ws) {
    dialogs.factoryResetConfirmActive = false;
    if (navigationState.goBackStack.length > 1) {
        navigationState.goBackStack.pop();
        const context = navigationState.goBackStack[navigationState.goBackStack.length - 1];
        sendContextChange(
            ws,
            context.uiaId,
            context.ctxtId,
            context.params,
            context.contextSeq,
            true
        );
    }
}

// "FactoryResetConfirm"'s "Yes" button (same "Global.No"-style forwarding, but with
// appData "Global.Yes" - see handleFactoryResetNo() above for the shared mechanism).
// Note: unlike handleSelectFactoryReset() (called with the uiaId the GUI's own click
// event carried, "syssettings"), this is called from dispatcher.js's generic
// "Global.Yes" case, whose uiaId is whatever the CURRENT event carried ("common", since
// that's what the confirm dialog's buttons send to) - not the uiaId that
// "FactoryResetProgress" actually belongs to. So this hardcodes "syssettings" rather
// than trusting a passed-in uiaId.
//
// The firmware (SetAllToFactoryDefaults, analysis 31b section 1.3) resets the settings of the car's
// modules, sets the flag /data/perform_factory_reset and reboots the unit, which wipes /data; its
// progress screen counts n/m while that runs and, after FactoryResetSuccess, stays where it is. The
// emulator counts the four phases of BLM_Settings_FactoryResetTAU, then returns every user setting
// to its default, writes the files and stays on the progress screen (EC 89): it has no unit to
// reboot, so reloading the page is the restart, and it shows the factory values. The emulator state
// (the disc, the sockets, the radio, the last source, the clock) is not touched (EC 88). The GUI
// disables the row without ignition or CAN and the Yes button while the car is speed restricted
// (_SetFactoryResetStatus, _disableSpeedRestricted); the emulator has no speed.
const FACTORY_RESET_PHASES = 4;
const FACTORY_RESET_PHASE_MS = 500;

function sendFactoryResetProgress(ws, done) {
    ws.send(
        JSON.stringify({
            msgType: 'msg',
            uiaId: 'syssettings',
            msgId: 'SendFactoryResetProgress',
            params: {
                payload: { u32ItemsComplete: done, u32ItemsTotal: FACTORY_RESET_PHASES }
            }
        })
    );
}

function handleFactoryResetYes(ws) {
    dialogs.factoryResetConfirmActive = false;
    dialogs.factoryResetProgressActive = true;
    sendContextChange(ws, 'syssettings', 'FactoryResetProgress', undefined, undefined, true);
    const step = (done) => {
        sendFactoryResetProgress(ws, done);
        if (done < FACTORY_RESET_PHASES) {
            setTimeout(() => step(done + 1), FACTORY_RESET_PHASE_MS);
            return;
        }
        settings.resetAll();
        settings.saveUserSettings();
        dialogs.factoryResetProgressActive = false;
        logger.info('syssettings', 'factory reset done: reload the page to restart the unit');
    };
    step(0);
}

// Events of this application (see docs/NATIVE_MAP.md), dispatched by eventId.
const events = {
    // The firmware context is literally named SelectTimeZone.
    SelectTimeZone: (ws, _params, uiaId) => sendContextChange(ws, uiaId, 'SelectTimeZone'),
    // These are native commands, not GUI contexts.
    SelectDisplayOff: () => {},
    SelectDisplayClock: () => {},
    // These rows are visible but disabled in the vehicle configuration.
    SetAppleCarPlay: (ws) => sendDevicesState(ws),
    SetAndroidAuto: (ws) => sendDevicesState(ws),
    SelectLanguageConf: (ws, params) => handleSelectLanguageConf(ws, params),
    SetLanguage: (ws, params) => handleSetLanguage(ws, params),
    SetTimeFormat: (_ws, params) => handleSetTimeFormat(params),
    SetUnitsTemperature: (_ws, params) => handleSetUnitsTemperature(params),
    SetUnitsDistance: (_ws, params) => handleSetUnitsDistance(params),
    SetDayNightAuto: (_ws, params) => handleSetDisplayDayNight(params),
    SetBrightness: (_ws, params) => handleSetDisplayBrightness(params),
    SetContrast: (_ws, params) => handleSetDisplayContrast(params),
    DisplaySettingsResetConf: (ws) => handleDisplayReset(ws),
    SetGpsSync: (_ws, params) => handleSetGpsSync(params),
    SetTimeZone: (_ws, params) => handleSetTimeZone(params),
    SetDaylightSavingTime: (_ws, params) => handleSetDaylightSavingTime(params),
    SetTime: (_ws, params) => handleSetTime(params),
    SelectChangeLanguage: (ws, _params, uiaId) => handleSelectChangeLanguage(ws, uiaId),
    SelectAgreementsAndDisclaimers: (ws, _params, uiaId) =>
        handleSelectAgreementsAndDisclaimers(ws, uiaId),
    SelectFactoryReset: (ws, _params, uiaId) => handleSelectFactoryReset(ws, uiaId)
};

// Dialogs this application answers for the shared Global.Yes / Global.No, as [flag, handler]
// in the order they are tried.
const dialogAnswers = {
    yes: [
        ['factoryResetConfirmActive', handleFactoryResetYes],
        ['displayResetConfirmActive', handleDisplayResetYes]
    ],
    no: [
        ['languageConfActive', handleLanguageConfNo],
        ['factoryResetConfirmActive', handleFactoryResetNo],
        ['displayResetConfirmActive', handleDisplayResetNo]
    ]
};

// Going back closes the dialog on top of the stack, so its flags must be cleared.
function closeDialogsOf(top) {
    if (top.uiaId === 'syssettings' && top.ctxtId === 'LanguageConf') {
        dialogs.languageConfActive = false;
        dialogs.pendingLanguageId = null;
    }
    if (top.uiaId === 'syssettings' && top.ctxtId === 'FactoryResetConfirm') {
        dialogs.factoryResetConfirmActive = false;
    }
}

module.exports = {
    uiaId: 'syssettings',
    dialogs: dialogs,
    dialogAnswers: dialogAnswers,
    closeDialogsOf: closeDialogsOf,
    events: events,
    handleSelectLanguageConf: handleSelectLanguageConf,
    handleSetLanguage: handleSetLanguage,
    handleLanguageConfNo: handleLanguageConfNo,
    handleSetTimeFormat: handleSetTimeFormat,
    handleSetUnitsTemperature: handleSetUnitsTemperature,
    handleSetUnitsDistance: handleSetUnitsDistance,
    sendDisplayState: sendDisplayState,
    handleSetDisplayDayNight: handleSetDisplayDayNight,
    handleSetDisplayBrightness: handleSetDisplayBrightness,
    handleSetDisplayContrast: handleSetDisplayContrast,
    handleDisplayReset: handleDisplayReset,
    handleDisplayResetNo: handleDisplayResetNo,
    handleDisplayResetYes: handleDisplayResetYes,
    sendClockState: sendClockState,
    sendDevicesState: sendDevicesState,
    handleSetGpsSync: handleSetGpsSync,
    handleSetTimeZone: handleSetTimeZone,
    handleSetDaylightSavingTime: handleSetDaylightSavingTime,
    handleSetTime: handleSetTime,
    handleSelectChangeLanguage: handleSelectChangeLanguage,
    handleSelectAgreementsAndDisclaimers: handleSelectAgreementsAndDisclaimers,
    handleSelectFactoryReset: handleSelectFactoryReset,
    handleFactoryResetNo: handleFactoryResetNo,
    handleFactoryResetYes: handleFactoryResetYes
};
