const protocol = require('../protocol');
const sendContextChange = protocol.sendContextChange;
const vehicleState = require('../services/vehicleState');
const settings = require('../services/settings');
const hudRules = require('../services/hudRules');
const navigationState = require('../state/navigationState');
const logger = require('../../logger');

// Dialog state of this application (what the shared Global.Yes / Global.No answer, see commonApp.js).
const dialogs = {
    hudResetConfirmActive: false,
    hudResetProgressActive: false,
    hudDisplayInfoResetConfirmActive: false,
    doorLockResetConfirmActive: false,
    doorLockResetProgressActive: false,
    turnResetConfirmActive: false,
    turnResetProgressActive: false,
    lightingResetConfirmActive: false,
    lightingResetProgressActive: false,
    drssResetConfirmActive: false,
    sbsResetConfirmActive: false,
    sbsJ36IpmResetConfirmActive: false,
    sbsJ36IpmResetProgressActive: false,
    fowResetConfirmActive: false,
    ldwsResetConfirmActive: false,
    lasResetConfirmActive: false,
    lasResetProgressActive: false,
    sliResetConfirmActive: false,
    sliResetProgressActive: false
};

// Send optional-equipment flags before settings screens are opened. One message per flag of the
// firmware's tables (vehicleState.current().flags); the value is the one the car's configuration gives.
function sendVehicleFeatureInstalled(ws) {
    vehicleState.current().flags.forEach(function (flag) {
        let payload = { evData: flag.value };
        if (flag.message === 'ParkingSensor_Installed') {
            payload = { parkingSensorConfig: flag.value === 1 ? 'Installed' : 'NOTInstalled' };
        }
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: flag.uiaId,
            msgId: flag.message,
            params: { payload: payload }
        });
        ws.send(msg);
        logger.debug('vehsettings', 'Sent vehicle feature installed state');
    });
}

// The capability reports that come from the car's signals: the newer blind spot monitor and TSR.
function sendVehicleCapabilityState(ws) {
    const { profile, derived } = vehicleState.current();
    [
        ['NewBSM_Support', Number(profile.signals.newBsm)],
        ['TSRStatus', profile.signals.tsr.status],
        ['TSRMode', derived.tsrModeForGui]
    ].forEach(function (entry) {
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: 'vehsettings',
            msgId: entry[0],
            params: { payload: { evData: entry[1] } }
        });
        ws.send(msg);
        logger.debug('vehsettings', 'Sent vehicle capability state');
    });
}

// HudType is a separate hardware signal. Before the car reports a type (null) the firmware sends none.
function sendHudType(ws) {
    const hudType = vehicleState.current().profile.signals.hud.type;
    if (hudType === null) {
        return;
    }
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'vehsettings',
        msgId: 'HudType',
        params: { payload: { evData: hudType } }
    });
    ws.send(msg);
    logger.debug('vehsettings', 'Sent vehicle HUD type');
}

function sendNavigationAvailability(ws) {
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'vehsettings',
        msgId: 'NAVIEquipped',
        params: {
            payload: {
                evData: vehicleState.current().profile.headUnit.navigationCard ? 'On' : 'Off'
            }
        }
    });
    ws.send(msg);
    logger.debug('vehsettings', 'Sent navigation SD card state');
}

// Vehicle and Safety settings stay disabled until the GUI receives IgnitionStatus 1 (its _delayStatus
// starts "disabled" and is released by this message plus a 2 s timer) and while the state is 0. The
// firmware sends the message when the body control module answers; the emulated car always answers, so
// the message is sent whether or not the profile gives the ignition.
function sendIgnitionStatus(ws) {
    const { ignition } = vehicleState.current().profile.signals;
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'vehsettings',
        msgId: 'IgnitionStatus',
        params: { payload: { evData: ignition ? 1 : 0 } }
    });
    ws.send(msg);
    logger.debug('vehsettings', 'Sent ignition state');
}

function sendHudState(ws) {
    const values = settings.currentSettings;
    [
        ['HUDHeight', values.hudHeight],
        ['HUDBrightnessControl', values.hudBrightnessControl],
        ['HUDBrightness', values.hudBrightness],
        ['HUDCalibration', values.hudCalibration],
        [
            'GetHUDRotation',
            {
                '-3': 'Level_minus_3',
                '-2': 'Level_minus_2',
                '-1': 'Level_minus_1',
                0: 'Level_Default',
                1: 'Level_plus_1',
                2: 'Level_plus_2',
                3: 'Level_plus_3'
            }[values.hudRotation]
        ],
        ['HUDNavigation', values.hudNavigation],
        ['HUDDisplay', values.hudDisplay],
        ['GetHUDStreet', values.hudStreetInformation],
        ['GetHUDNavigation', values.hudNavigationScreen],
        ['Hud_ControlAllowed', 1],
        ['HUDError', 0]
    ].forEach(function (entry) {
        ws.send(
            JSON.stringify({
                msgType: 'msg',
                uiaId: 'vehsettings',
                msgId: entry[0],
                params: { payload: { evData: entry[1] } }
            })
        );
    });
}

function saveHudValue(name, value) {
    settings.currentSettings[name] = value;
    settings.saveUserSettings();
}

function isJ36IpmScbsProfile() {
    return vehicleState.current().derived.installed.items.SCBS_J36IPM;
}

function normalizeScbsMode(value) {
    const enabled = value === 'SCBS_On' || value === 'SBS_On';
    return enabled ? 'SCBS_On' : 'SCBS_Off';
}

function normalizeJ36IpmScbsDistance(value) {
    switch (value) {
        case 'SCBSDistance_Long':
        case 'SBS_Distance_Long':
            return 'SCBSDistance_Long';
        case 'SCBSDistance_Middle':
        case 'SBS_Distance_Middle':
            return 'SCBSDistance_Middle';
        case 'SCBSDistance_Short':
        case 'SBS_Distance_Short':
        default:
            return 'SCBSDistance_Short';
    }
}

function normalizeSbsDistance(value) {
    switch (value) {
        case 'SBS_Distance_Long':
        case 'SCBSDistance_Long':
            return 'SBS_Distance_Long';
        case 'SBS_Distance_Short':
        case 'SCBSDistance_Short':
        default:
            return 'SBS_Distance_Short';
    }
}

function normalizeBsmSystem(value) {
    return value === 'BSM_Off' ? 'BSM_Off' : 'BSM_On';
}

function sendSafetyState(ws) {
    const values = settings.currentSettings;
    const bsmSystem = normalizeBsmSystem(values.bsmSystem);
    const scbsMode = normalizeScbsMode(values.scbsMode);
    const sbsDistance = normalizeSbsDistance(values.sbsDistance);
    const j36IpmScbsDistance = normalizeJ36IpmScbsDistance(values.sbsDistance);
    [
        ['GetDRSS', values.drssMode],
        ['GetDRSSDistance', values.drssDistance],
        ['GetSBS', values.sbsMode],
        ['GetSBSDistance', sbsDistance],
        ['GetSBSBuzzerVolume', values.sbsBuzzerVolume],
        ['GetSCBS', scbsMode],
        ['GetSBS_SCBS_J36IPM', scbsMode],
        ['GetSBS_SCBS_DistanceJ36IPM', j36IpmScbsDistance],
        ['GetFOW', values.fowMode],
        ['GetFOWDistance', values.fowDistance],
        ['GetFOWBuzzerVolume', values.fowBuzzerVolume],
        ['GetBSMBuzzerVolume', values.bsmBuzzerVolume],
        ['BSMSystem_Status', bsmSystem],
        ['GetLDWSTiming', values.ldwsTiming],
        ['GetLDWSWarning', values.ldwsWarning],
        ['GetBuzzerSetting', values.ldwsSound],
        ['GetLDWSBuzzerVolume', values.ldwsSoundVolume],
        ['GetLASIntervention', values.lasIntervention],
        ['GetLASAlert', values.lasAlert],
        ['GetMRCCDistanceControl', values.mrccDistanceControl],
        ['GetDA', values.driverAttentionAlert],
        ['GetSLC', values.speedLimitCaution],
        ['GetCautionSpeed', values.cautionSpeed],
        ['GetSLS_HUD', values.speedLimitHud],
        ['GetSLS_Center', values.speedLimitCenter],
        ['GetTVMAutoViewStart', values.tvmAutoViewStart],
        ['GetTVMVehiclePathLine', values.tvmVehiclePathLine],
        ['GetTVMFrontViewDisplay', values.tvmFrontViewDisplay],
        ['GetRainSensingWiper', values.autoWiper]
    ].forEach(function (entry) {
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: 'vehsettings',
            msgId: entry[0],
            params: { payload: { evData: entry[1] } }
        });
        ws.send(msg);
        logger.debug('vehsettings', 'Sent safety state');
    });

    // The firmware does not send the parking sensor setting while the 360 view monitor (TVM) is
    // installed (Get_ParkingSensor_cb skips it, report 07 and ERRATA stage C).
    if (vehicleState.current().derived.installed.items.TVM) {
        return;
    }
    const parkingSensorMsg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'vehsettings',
        msgId: 'GetParkingSensor',
        params: { payload: { parkingSensorSetting: values.parkingSensor } }
    });
    ws.send(parkingSensorMsg);
    logger.debug('vehsettings', 'Sent parking sensor state');
}

function saveSafetyValue(name, value) {
    settings.currentSettings[name] = value;
    settings.saveUserSettings();
}

function sendBsmSystemState(ws) {
    const statusMsg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'vehsettings',
        msgId: 'BSMSystem_Status',
        params: { payload: { evData: normalizeBsmSystem(settings.currentSettings.bsmSystem) } }
    });
    ws.send(statusMsg);
    logger.debug('vehsettings', 'Sent BSM system state');

    const volumeMsg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'vehsettings',
        msgId: 'GetBSMBuzzerVolume',
        params: { payload: { evData: settings.currentSettings.bsmBuzzerVolume } }
    });
    ws.send(volumeMsg);
    logger.debug('vehsettings', 'Sent BSM volume state');
}

function getSafetyResetDefaults() {
    const j36IpmScbs = isJ36IpmScbsProfile();
    return {
        drssMode: 'DRSS_Off',
        drssDistance: 'DRSS_Distance_Short',
        sbsMode: 'SBS_Off',
        sbsDistance: j36IpmScbs ? 'SCBSDistance_Middle' : 'SBS_Distance_Short',
        sbsBuzzerVolume: j36IpmScbs ? 'SBS_Vol_Big' : 'SBS_Vol_No_Alarm',
        scbsMode: j36IpmScbs ? 'SCBS_On' : 'SCBS_Off',
        fowMode: 'FOW_Off',
        fowDistance: 'FOW_Distance_Short',
        fowBuzzerVolume: 'FOW_Vol_No_Alarm'
    };
}

function handleGoSBS(ws) {
    sendContextChange(ws, 'vehsettings', 'SBS');
}

function handleGoSBS_SCBS(ws) {
    sendContextChange(ws, 'vehsettings', 'SBS_SCBS');
}

function handleGoSBS_SCBS_J36IPM(ws) {
    sendContextChange(ws, 'vehsettings', 'SBS_SCBS_J36IPM');
    sendSafetyState(ws);
}

function handleGoFOW(ws) {
    sendContextChange(ws, 'vehsettings', 'FOW');
}

function handleOpenSafetyContext(ws, contextId) {
    sendContextChange(ws, 'vehsettings', contextId);
    sendSafetyState(ws);
}

function handleSelectSpeedLimitInfo(ws) {
    // As in the firmware, no rule may match (no colour HUD, no new-style TSR): nothing opens.
    const { profile, derived } = vehicleState.current();
    const contextId = hudRules.speedLimitContext({
        hudType: profile.signals.hud.type,
        vehicleType: derived.model.guiString,
        tsrStatus: profile.signals.tsr.status,
        tsrMode: profile.signals.tsr.mode
    });
    if (contextId) {
        handleOpenSafetyContext(ws, contextId);
    }
}

function handleGoDRSSReset(ws) {
    dialogs.drssResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'DRSSReset');
}

function handleDrssResetNo(ws) {
    dialogs.drssResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleDrssResetYes(ws) {
    dialogs.drssResetConfirmActive = false;
    const defaults = getSafetyResetDefaults();
    settings.currentSettings.drssMode = defaults.drssMode;
    settings.currentSettings.drssDistance = defaults.drssDistance;
    settings.saveUserSettings();
    sendSafetyState(ws);
    returnToPreviousContext(ws);
}

function handleGoSbsReset(ws) {
    dialogs.sbsResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'SBSReset');
}

function handleGoSbsJ36IpmReset(ws) {
    dialogs.sbsJ36IpmResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'SBS_SCBSReset_J36IPM', undefined, undefined, true);
}

function handleSbsJ36IpmResetNo(ws) {
    dialogs.sbsJ36IpmResetConfirmActive = false;
    sendContextChange(ws, 'vehsettings', 'SBS_SCBS_J36IPM', undefined, undefined, true);
    sendSafetyState(ws);
}

function handleSbsJ36IpmResetYes(ws) {
    dialogs.sbsJ36IpmResetConfirmActive = false;
    dialogs.sbsJ36IpmResetProgressActive = true;
    sendContextChange(
        ws,
        'vehsettings',
        'SBS_SCBSResetProgress_J36IPM',
        undefined,
        undefined,
        true
    );

    setTimeout(function () {
        const defaults = getSafetyResetDefaults();
        settings.currentSettings.sbsMode = defaults.sbsMode;
        settings.currentSettings.sbsDistance = defaults.sbsDistance;
        settings.currentSettings.sbsBuzzerVolume = defaults.sbsBuzzerVolume;
        settings.currentSettings.scbsMode = defaults.scbsMode;
        settings.saveUserSettings();
        sendSafetyState(ws);
        dialogs.sbsJ36IpmResetProgressActive = false;
        if (
            navigationState.goBackStack.length > 0 &&
            navigationState.goBackStack[navigationState.goBackStack.length - 1].ctxtId ===
                'SBS_SCBS_J36IPM'
        ) {
            navigationState.goBackStack.pop();
        }
        sendContextChange(ws, 'vehsettings', 'SafetyTab', undefined, undefined, true);
    }, 800);
}

function handleSbsResetNo(ws) {
    dialogs.sbsResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleSbsResetYes(ws) {
    dialogs.sbsResetConfirmActive = false;
    const defaults = getSafetyResetDefaults();
    settings.currentSettings.sbsMode = defaults.sbsMode;
    settings.currentSettings.sbsDistance = defaults.sbsDistance;
    settings.currentSettings.sbsBuzzerVolume = defaults.sbsBuzzerVolume;
    settings.currentSettings.scbsMode = defaults.scbsMode;
    settings.saveUserSettings();
    sendSafetyState(ws);
    returnToPreviousContext(ws);
}

function handleGoFowReset(ws) {
    dialogs.fowResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'FOWReset');
}

function handleFowResetNo(ws) {
    dialogs.fowResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleFowResetYes(ws) {
    dialogs.fowResetConfirmActive = false;
    const defaults = getSafetyResetDefaults();
    settings.currentSettings.fowMode = defaults.fowMode;
    settings.currentSettings.fowDistance = defaults.fowDistance;
    settings.currentSettings.fowBuzzerVolume = defaults.fowBuzzerVolume;
    settings.saveUserSettings();
    sendSafetyState(ws);
    returnToPreviousContext(ws);
}

function handleGoLdwsReset(ws) {
    dialogs.ldwsResetConfirmActive = true;
    handleOpenSafetyContext(ws, 'LDWSReset');
}

function handleLdwsResetNo(ws) {
    dialogs.ldwsResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleLdwsResetYes(ws) {
    dialogs.ldwsResetConfirmActive = false;
    settings.currentSettings.ldwsTiming = 'LDWS_Timing_Online';
    settings.currentSettings.ldwsWarning = 'LDWS_Warning_Rare';
    settings.currentSettings.ldwsSound = 'LDWS_Sound_Buzzer';
    settings.currentSettings.ldwsSoundVolume = 'LDWS_Vol_High';
    settings.saveUserSettings();
    sendSafetyState(ws);
    returnToPreviousContext(ws);
}

function handleGoLasReset(ws) {
    dialogs.lasResetConfirmActive = true;
    handleOpenSafetyContext(ws, 'LASReset');
}

function handleLasResetNo(ws) {
    dialogs.lasResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleLasResetYes(ws) {
    dialogs.lasResetConfirmActive = false;
    dialogs.lasResetProgressActive = true;
    sendContextChange(ws, 'vehsettings', 'LASResetProgress', undefined, undefined, true);

    setTimeout(function () {
        settings.currentSettings.lasIntervention = 'LAS_Intervention_On';
        settings.currentSettings.ldwsTiming = 'LDWS_Timing_Online';
        settings.currentSettings.ldwsWarning = 'LDWS_Warning_Ofen';
        settings.currentSettings.lasAlert = 'LAS_Alert_On';
        settings.currentSettings.ldwsSound = 'LDWS_Sound_Vibration';
        settings.currentSettings.ldwsSoundVolume = 'LDWS_Vol_Low';
        settings.saveUserSettings();
        sendSafetyState(ws);
        dialogs.lasResetProgressActive = false;

        while (navigationState.goBackStack.length > 0) {
            const context = navigationState.goBackStack[navigationState.goBackStack.length - 1];
            if (context.uiaId !== 'vehsettings' || context.ctxtId === 'SafetyTab') {
                break;
            }
            navigationState.goBackStack.pop();
        }
        sendContextChange(ws, 'vehsettings', 'SafetyTab', undefined, undefined, true);
    }, 800);
}

function handleGoSliReset(ws) {
    dialogs.sliResetConfirmActive = true;
    handleOpenSafetyContext(ws, 'SLIReset');
}

function handleSliResetNo(ws) {
    dialogs.sliResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleSliResetYes(ws) {
    dialogs.sliResetConfirmActive = false;
    dialogs.sliResetProgressActive = true;
    sendContextChange(ws, 'vehsettings', 'SLIResetProgress', undefined, undefined, true);

    setTimeout(function () {
        settings.currentSettings.speedLimitCaution = 'SLC_Off';
        settings.currentSettings.cautionSpeed = 'SLCS_0';
        settings.currentSettings.speedLimitHud = 'SLS_HUD_On';
        settings.currentSettings.speedLimitCenter = 'SLS_Center_On';
        settings.saveUserSettings();
        sendSafetyState(ws);
        dialogs.sliResetProgressActive = false;
        returnToPreviousContext(ws);
    }, 800);
}

function getHudResetDefaults() {
    return {
        hudHeight: 0,
        hudBrightnessControl: 1,
        hudBrightness: 0,
        hudCalibration: 0,
        hudRotation: 0,
        hudNavigation: 2,
        hudDisplay: 1,
        hudStreetInformation: 'Street_Always',
        hudNavigationScreen: 'Navigation_Maneuver'
    };
}

function handleGoHudReset(ws) {
    dialogs.hudResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'HUDReset');
}

function handleHudResetNo(ws) {
    dialogs.hudResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleHudResetYes(ws) {
    dialogs.hudResetConfirmActive = false;
    dialogs.hudResetProgressActive = true;
    sendContextChange(ws, 'vehsettings', 'HUDProgress', undefined, undefined, true);

    const defaults = getHudResetDefaults();
    Object.keys(defaults).forEach(function (name) {
        settings.currentSettings[name] = defaults[name];
    });
    settings.saveUserSettings();
    sendHudState(ws);

    dialogs.hudResetProgressActive = false;
    returnToPreviousContext(ws);
}

function handleDisplayInfoReset(ws) {
    dialogs.hudDisplayInfoResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'HUDDisplayInfoReset');
}

function handleDisplayInfoResetNo(ws) {
    dialogs.hudDisplayInfoResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleDisplayInfoResetYes(ws) {
    dialogs.hudDisplayInfoResetConfirmActive = false;
    settings.currentSettings.hudNavigation = 2;
    settings.currentSettings.hudStreetInformation = 'Street_Always';
    settings.currentSettings.hudNavigationScreen = 'Navigation_Maneuver';
    settings.saveUserSettings();
    sendHudState(ws);
    returnToPreviousContext(ws);
}

function returnToPreviousContext(ws) {
    const stack = navigationState.goBackStack;
    if (
        stack.length > 0 &&
        (stack[stack.length - 1].ctxtId === 'HUDReset' ||
            stack[stack.length - 1].ctxtId === 'HUDDisplayInfoReset' ||
            stack[stack.length - 1].ctxtId === 'DoorLockReset' ||
            stack[stack.length - 1].ctxtId === 'TurnReset' ||
            stack[stack.length - 1].ctxtId === 'DRSSReset' ||
            stack[stack.length - 1].ctxtId === 'SBSReset' ||
            stack[stack.length - 1].ctxtId === 'SBS_SCBSReset_J36IPM' ||
            stack[stack.length - 1].ctxtId === 'FOWReset' ||
            stack[stack.length - 1].ctxtId === 'LDWSReset' ||
            stack[stack.length - 1].ctxtId === 'LASReset' ||
            stack[stack.length - 1].ctxtId === 'SLIReset')
    ) {
        stack.pop();
    }
    if (stack.length > 0) {
        const context = stack[stack.length - 1];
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

function handleHudEvent(ws, eventId, params) {
    const value = params && params.payload && params.payload.evData;
    switch (eventId) {
        case 'SetHudHeight':
            saveHudValue('hudHeight', value);
            break;
        case 'SetHudBrightnessControl':
            saveHudValue('hudBrightnessControl', value);
            break;
        case 'SetHudBrightness':
            saveHudValue('hudBrightness', value);
            break;
        case 'SetHudCalibration':
            saveHudValue('hudCalibration', value);
            break;
        case 'SetHUDRotation':
            saveHudValue(
                'hudRotation',
                {
                    Level_minus_3: -3,
                    Level_minus_2: -2,
                    Level_minus_1: -1,
                    Level_Default: 0,
                    Level_plus_1: 1,
                    Level_plus_2: 2,
                    Level_plus_3: 3
                }[value]
            );
            break;
        case 'SetHudNavigation':
            saveHudValue('hudNavigation', value);
            break;
        case 'SetHudOpenClose':
            saveHudValue('hudDisplay', value);
            break;
        case 'SelectDisplayInformation':
            sendContextChange(ws, 'vehsettings', 'HUDDisplayInformation');
            return true;
        case 'SelectDisplayInformationJ36':
            sendContextChange(ws, 'vehsettings', 'HUDDisplayInformationJ36');
            return true;
        case 'SelectHUDStreet':
            sendContextChange(ws, 'vehsettings', 'HUDStreetInformation');
            return true;
        case 'SelectHUDNavigationScreen':
            sendContextChange(ws, 'vehsettings', 'HUDNavigation');
            return true;
        case 'SetHUDStreet':
            saveHudValue('hudStreetInformation', value);
            return true;
        case 'SelectHUDNavigation':
            saveHudValue('hudNavigationScreen', value);
            return true;
        case 'SelectDisplayReset':
            handleDisplayInfoReset(ws);
            return true;
        case 'GoHUDReset':
            handleGoHudReset(ws);
            return true;
        default:
            return false;
    }
}

// Settings -> Vehicle -> Door Lock / Unlock Mode / Door Lock Mode.
function handleGoDoorLock(ws) {
    sendContextChange(ws, 'vehsettings', 'DoorLock');
}

function handleGoUnlockMode(ws) {
    sendContextChange(ws, 'vehsettings', 'UnlockMode');
}

function handleGoDoorLockMode(ws) {
    sendContextChange(ws, 'vehsettings', 'DoorLockMode');
}

// These events use bare Go* IDs rather than the generic Select fallback.
function handleGoKeylessLockBeepVol(ws) {
    sendContextChange(ws, 'vehsettings', 'KeylessLockBeepVol');
}

function handleGoDoorRelockTime(ws) {
    sendContextChange(ws, 'vehsettings', 'DoorRelockTime');
}

// The client caches these Get* values and does not request them on demand.
function sendDoorLockState(ws) {
    const values = settings.currentSettings;
    [
        ['GetAutoDoorLockAT6', values.doorLockAT6Mode],
        ['GetKeylessLockBeepVol', values.keylessLockBeepVol],
        ['GetAutoRelockTimer', values.doorRelockTimer],
        ['GetUnlockMode', values.unlockMode],
        ['GetWalkAwayLock', values.walkAwayLock],
        ['GetHandsFreeLiftgate', values.handsFreeLiftgate]
    ].forEach(function (entry) {
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: 'vehsettings',
            msgId: entry[0],
            params: { payload: { evData: entry[1] } }
        });
        ws.send(msg);
        logger.debug('vehsettings', 'Sent door lock state');
    });
}

// Hardware reports speed alarm as one signal: 1 is off, 2..51 are thresholds.
function sendSpeedAlarmState(ws) {
    const values = settings.currentSettings;
    const evData = values.speedAlarmOnOff === 'SpeedAlarm_On' ? values.speedAlarmValue : 1;
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'vehsettings',
        msgId: 'GetSpeedAlarm',
        params: { payload: { evData: evData } }
    });
    ws.send(msg);
    logger.debug('vehsettings', 'Sent speed alarm state');
}

function saveVehicleSettingValue(name, value) {
    settings.currentSettings[name] = value;
    settings.saveUserSettings();
}

// Re-send Get* values after each update so the GUI refreshes immediately.
function handleVehicleSettingsEvent(ws, eventId, params) {
    const value = params && params.payload && params.payload.evData;
    switch (eventId) {
        case 'SetAutoDoorLockAT6':
            saveVehicleSettingValue('doorLockAT6Mode', value);
            sendDoorLockState(ws);
            return true;
        case 'SetKeylessLockBeepVol':
            saveVehicleSettingValue('keylessLockBeepVol', value);
            sendDoorLockState(ws);
            return true;
        case 'SetAutoRelockTimer':
            saveVehicleSettingValue('doorRelockTimer', value);
            sendDoorLockState(ws);
            return true;
        case 'SetUnlockMode':
            saveVehicleSettingValue('unlockMode', value);
            sendDoorLockState(ws);
            return true;
        case 'SetWalkAwayLock':
            saveVehicleSettingValue('walkAwayLock', value);
            sendDoorLockState(ws);
            return true;
        case 'SetHandsFreeLiftgate':
            saveVehicleSettingValue('handsFreeLiftgate', value);
            sendDoorLockState(ws);
            return true;
        case 'SetSpeedAlarmOnOff':
            saveVehicleSettingValue('speedAlarmOnOff', value);
            sendSpeedAlarmState(ws);
            return true;
        case 'SetSpeedAlarm':
            saveVehicleSettingValue('speedAlarmValue', value);
            sendSpeedAlarmState(ws);
            return true;
        default:
            return false;
    }
}

function handleSafetySettingsEvent(ws, eventId, params) {
    let value = params && params.payload && params.payload.evData;
    switch (eventId) {
        case 'SetDRSS':
            saveSafetyValue('drssMode', value);
            sendSafetyState(ws);
            return true;
        case 'SetDRSSDistance':
            saveSafetyValue('drssDistance', value);
            sendSafetyState(ws);
            return true;
        case 'SetSBS':
            saveSafetyValue('sbsMode', value);
            sendSafetyState(ws);
            return true;
        case 'SetSBSDistance':
            saveSafetyValue('sbsDistance', value);
            sendSafetyState(ws);
            return true;
        case 'SetSBSBuzzerVolume':
            saveSafetyValue('sbsBuzzerVolume', value);
            sendSafetyState(ws);
            return true;
        case 'SetSCBS':
        case 'SetSCBSMode_J36IPM':
            if (
                value !== 'SCBS_On' &&
                value !== 'SCBS_Off' &&
                value !== 'SBS_On' &&
                value !== 'SBS_Off'
            ) {
                value =
                    normalizeScbsMode(settings.currentSettings.scbsMode) === 'SCBS_On'
                        ? 'SCBS_Off'
                        : 'SCBS_On';
            }
            saveSafetyValue('scbsMode', normalizeScbsMode(value));
            sendSafetyState(ws);
            return true;
        case 'SetSCBSDistance_J36IPM':
            saveSafetyValue('sbsDistance', normalizeJ36IpmScbsDistance(value));
            sendSafetyState(ws);
            return true;
        case 'SetFOW':
            saveSafetyValue('fowMode', value);
            sendSafetyState(ws);
            return true;
        case 'SetFOWDistance':
            saveSafetyValue('fowDistance', value);
            sendSafetyState(ws);
            return true;
        case 'SetFOWBuzzerVolume':
            saveSafetyValue('fowBuzzerVolume', value);
            sendSafetyState(ws);
            return true;
        case 'SetRainSensingWiper':
            saveSafetyValue('autoWiper', value);
            sendSafetyState(ws);
            return true;
        case 'SetBSMSystem':
            if (value !== 'BSM_On' && value !== 'BSM_Off') {
                value =
                    normalizeBsmSystem(settings.currentSettings.bsmSystem) === 'BSM_On'
                        ? 'BSM_Off'
                        : 'BSM_On';
            }
            saveSafetyValue('bsmSystem', normalizeBsmSystem(value));
            sendBsmSystemState(ws);
            return true;
        case 'SetBSMBuzzerVolume':
        case 'SetBSMVolume':
            saveSafetyValue('bsmBuzzerVolume', value);
            sendBsmSystemState(ws);
            return true;
        case 'SetLDWSTiming':
            saveSafetyValue('ldwsTiming', value);
            sendSafetyState(ws);
            return true;
        case 'SetLDWSWarning':
            saveSafetyValue('ldwsWarning', value);
            sendSafetyState(ws);
            return true;
        case 'SetLASSound':
        case 'SetBuzzerSetting':
            saveSafetyValue('ldwsSound', value);
            sendSafetyState(ws);
            return true;
        case 'SetLDWSBuzzerVolume':
        case 'SetLDWSRumbleVolume':
        case 'SetLASSoundVol':
            saveSafetyValue('ldwsSoundVolume', value);
            sendSafetyState(ws);
            return true;
        case 'SetLASIntervention':
            settings.currentSettings.lasIntervention = value;
            if (value === 'LAS_Intervention_Off') {
                settings.currentSettings.ldwsTiming = 'LDWS_Timing_Online';
                settings.currentSettings.ldwsWarning = 'LDWS_Warning_Med';
            } else if (value === 'LAS_Intervention_On') {
                settings.currentSettings.ldwsTiming = 'LDWS_Timing_Online';
                settings.currentSettings.ldwsWarning = 'LDWS_Warning_Ofen';
            }
            settings.saveUserSettings();
            sendSafetyState(ws);
            return true;
        case 'SetLASAlert':
            saveSafetyValue('lasAlert', value);
            sendSafetyState(ws);
            return true;
        case 'SetMRCCDistanceControl':
            saveSafetyValue('mrccDistanceControl', value);
            sendSafetyState(ws);
            return true;
        case 'SetDA':
            saveSafetyValue('driverAttentionAlert', value);
            sendSafetyState(ws);
            return true;
        case 'SetParkingSensor':
            saveSafetyValue(
                'parkingSensor',
                params && params.payload && params.payload.parkingSensorSetting
            );
            sendSafetyState(ws);
            return true;
        case 'SetSLC':
            saveSafetyValue('speedLimitCaution', value);
            sendSafetyState(ws);
            return true;
        case 'SetCautionSpeed':
            saveSafetyValue('cautionSpeed', value);
            sendSafetyState(ws);
            return true;
        case 'SetSLS_HUD':
        case 'SetSLS_WHUD':
            saveSafetyValue('speedLimitHud', value);
            sendSafetyState(ws);
            return true;
        case 'SetSLS_Center':
            saveSafetyValue('speedLimitCenter', value);
            sendSafetyState(ws);
            return true;
        case 'SetTVMAutoViewStart':
            saveSafetyValue('tvmAutoViewStart', value);
            sendSafetyState(ws);
            return true;
        case 'SetTVMVehiclePathLine':
            saveSafetyValue('tvmVehiclePathLine', value);
            sendSafetyState(ws);
            return true;
        case 'SetTVMFrontViewDisplay':
            saveSafetyValue('tvmFrontViewDisplay', value);
            sendSafetyState(ws);
            return true;
        default:
            return false;
    }
}

// Settings -> Vehicle -> Door Lock -> Reset. Same Yes/No + progress-spinner pattern as
// handleGoHudReset()/handleHudResetYes()/handleHudResetNo() above - see those for the
// full explanation of why the dialogs flags are needed here (commonApp.js's generic
// "Global.Yes"/"Global.No" events carry no indication of which dialog sent them).
function handleGoDoorLockReset(ws) {
    dialogs.doorLockResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'DoorLockReset');
}

function handleDoorLockResetNo(ws) {
    dialogs.doorLockResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleDoorLockResetYes(ws) {
    dialogs.doorLockResetConfirmActive = false;
    dialogs.doorLockResetProgressActive = true;
    sendContextChange(ws, 'vehsettings', 'DoorLockResetProgress', undefined, undefined, true);

    settings.currentSettings.doorLockAT6Mode = 'AT6_Off';
    settings.currentSettings.keylessLockBeepVol = 'KBV_Middle';
    settings.currentSettings.doorRelockTimer = 'Door_Relock_60_Sec';
    settings.currentSettings.unlockMode = 'Unlock_DriverSeat';
    settings.currentSettings.walkAwayLock = 'WalkAwayLock_Off';
    settings.currentSettings.handsFreeLiftgate = 'HandsFreeLiftgate_Off';
    settings.saveUserSettings();
    sendDoorLockState(ws);

    dialogs.doorLockResetProgressActive = false;
    returnToPreviousContext(ws);
}

// Turn settings also use the bare GoTurnSettings event.
function handleGoTurnSettings(ws) {
    sendContextChange(ws, 'vehsettings', 'TurnSettings');
}

// The client caches these Get* values.
function sendTurnSettingsState(ws) {
    const values = settings.currentSettings;
    [
        ['Get3FlashTurnSignal', values.threeFlashTurnSignal],
        ['GetTurnSignalIndicatorVolume', values.turnSignalIndicatorVolume]
    ].forEach(function (entry) {
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: 'vehsettings',
            msgId: entry[0],
            params: { payload: { evData: entry[1] } }
        });
        ws.send(msg);
        logger.debug('vehsettings', 'Sent turn settings state');
    });
}

function handleTurnSettingsEvent(ws, eventId, params) {
    const value = params && params.payload && params.payload.evData;
    switch (eventId) {
        case 'Set3FlashTurnSignal':
            saveVehicleSettingValue('threeFlashTurnSignal', value);
            sendTurnSettingsState(ws);
            return true;
        case 'SetTurnSignalIndicatorVolume':
            saveVehicleSettingValue('turnSignalIndicatorVolume', value);
            sendTurnSettingsState(ws);
            return true;
        default:
            return false;
    }
}

function handleGoTurnReset(ws) {
    dialogs.turnResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'TurnReset');
}

function handleTurnResetNo(ws) {
    dialogs.turnResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleTurnResetYes(ws) {
    dialogs.turnResetConfirmActive = false;
    dialogs.turnResetProgressActive = true;
    sendContextChange(ws, 'vehsettings', 'TurnProgress', undefined, undefined, true);

    settings.currentSettings.threeFlashTurnSignal = 'Three_Flash_Off';
    settings.currentSettings.turnSignalIndicatorVolume = 'Turn_Volume_Small';
    settings.saveUserSettings();
    sendTurnSettingsState(ws);

    dialogs.turnResetProgressActive = false;
    returnToPreviousContext(ws);
}

function sendLightingState(ws) {
    const values = settings.currentSettings;
    [
        ['GetILB', values.lightingInteriorBrightness],
        ['GetInteriorLightTimeoutDoorOpen', values.lightingInteriorTimeoutDoorOpen],
        ['GetInteriorLightTimeoutDoorClosed', values.lightingInteriorTimeoutDoorClosed],
        ['GetHBC', values.lightingHighBeamControl],
        ['GetAFS', values.lightingAfs],
        ['GetHeadlightOnWarning', values.lightingHeadlightOnWarning],
        ['GetHeadlightOffTimer', values.lightingHeadlightOffTimer],
        ['GetCHLT', values.lightingComingHome],
        ['GetLHL', values.lightingLeavingHome],
        ['GetDRL', values.lightingDaytimeRunningLights],
        ['GetAutoHeadlightSensitivity', values.lightingAutoHeadlightSensitivity]
    ].forEach(function (entry) {
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: 'vehsettings',
            msgId: entry[0],
            params: { payload: { evData: entry[1] } }
        });
        ws.send(msg);
        logger.debug('vehsettings', 'Sent lighting state');
    });
}

function handleGoLighting(ws) {
    sendContextChange(ws, 'vehsettings', 'Lighting');
}

function handleOpenLightingContext(ws, contextId) {
    sendContextChange(ws, 'vehsettings', contextId);
}

function handleLightingSettingsEvent(ws, eventId, params) {
    const value = params && params.payload && params.payload.evData;
    switch (eventId) {
        case 'SetHBC':
            saveVehicleSettingValue('lightingHighBeamControl', value);
            sendLightingState(ws);
            return true;
        case 'SetAFS':
            saveVehicleSettingValue('lightingAfs', value);
            sendLightingState(ws);
            return true;
        case 'SetHeadlightOnWarning':
            saveVehicleSettingValue('lightingHeadlightOnWarning', value);
            sendLightingState(ws);
            return true;
        case 'SetHeadlightOffTimer':
            saveVehicleSettingValue('lightingHeadlightOffTimer', value);
            sendLightingState(ws);
            return true;
        case 'SetCHLT':
            saveVehicleSettingValue('lightingComingHome', value);
            sendLightingState(ws);
            return true;
        case 'SetLHL':
            saveVehicleSettingValue('lightingLeavingHome', value);
            sendLightingState(ws);
            return true;
        case 'SetDaytimeRunningLights':
            saveVehicleSettingValue('lightingDaytimeRunningLights', value);
            sendLightingState(ws);
            return true;
        case 'SetAutoHeadlightSensitivity':
            saveVehicleSettingValue('lightingAutoHeadlightSensitivity', value);
            sendLightingState(ws);
            return true;
        case 'SetInteriorLightTimeoutDoorOpen':
            saveVehicleSettingValue('lightingInteriorTimeoutDoorOpen', value);
            sendLightingState(ws);
            return true;
        case 'SetInteriorLightTimeoutDoorClosed':
            saveVehicleSettingValue('lightingInteriorTimeoutDoorClosed', value);
            sendLightingState(ws);
            return true;
        case 'SetILB':
            saveVehicleSettingValue('lightingInteriorBrightness', value);
            sendLightingState(ws);
            return true;
        default:
            return false;
    }
}

function handleGoLightingReset(ws) {
    dialogs.lightingResetConfirmActive = true;
    sendContextChange(ws, 'vehsettings', 'LightingReset');
}

function handleLightingResetNo(ws) {
    dialogs.lightingResetConfirmActive = false;
    returnToPreviousContext(ws);
}

function handleLightingResetYes(ws) {
    dialogs.lightingResetConfirmActive = false;
    dialogs.lightingResetProgressActive = true;
    sendContextChange(ws, 'vehsettings', 'LightingResetProgress', undefined, undefined, true);

    settings.currentSettings.lightingInteriorBrightness = 'ILB_Medium';
    settings.currentSettings.lightingInteriorTimeoutDoorOpen = 'ILTDO_10_Min';
    settings.currentSettings.lightingInteriorTimeoutDoorClosed = 'ILTDC_7_5_Sec';
    settings.currentSettings.lightingHighBeamControl = 'HBC_Off';
    settings.currentSettings.lightingAfs = 'AFS_Off';
    settings.currentSettings.lightingHeadlightOnWarning = 'HOW_Off';
    settings.currentSettings.lightingHeadlightOffTimer = 'HOT_OFF';
    settings.currentSettings.lightingComingHome = 'CHL_OFF';
    settings.currentSettings.lightingLeavingHome = 'LHL_Off';
    settings.currentSettings.lightingDaytimeRunningLights = 'DRL_Off';
    settings.currentSettings.lightingAutoHeadlightSensitivity = 'AHS_Standard';
    settings.saveUserSettings();
    sendLightingState(ws);

    dialogs.lightingResetProgressActive = false;
    returnToPreviousContext(ws);
}

// Events of this application (see docs/NATIVE_MAP.md), dispatched by eventId.
const events = {
    SelectDRSS: (ws, _params, uiaId) => sendContextChange(ws, uiaId, 'DRSS'),
    SetHudHeight: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SetHudBrightnessControl: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SetHudBrightness: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SetHudCalibration: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SetHUDRotation: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SetHudNavigation: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SetHudOpenClose: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SelectDisplayInformation: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SelectDisplayInformationJ36: (ws, params, _uiaId, eventId) =>
        handleHudEvent(ws, eventId, params),
    SelectHUDStreet: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SetHUDStreet: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SelectHUDNavigationScreen: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SelectHUDNavigation: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    SelectDisplayReset: (ws, params, _uiaId, eventId) => handleHudEvent(ws, eventId, params),
    GoHUDReset: (ws) => handleGoHudReset(ws),
    GoDRSSReset: (ws) => handleGoDRSSReset(ws),
    GoSBSReset: (ws) => handleGoSbsReset(ws),
    GoSBS_SCBSReset: (ws) => handleGoSbsReset(ws),
    GoSBS_SCBS_J36IPMReset: (ws) => handleGoSbsJ36IpmReset(ws),
    ResetFOWSettings: (ws) => handleGoFowReset(ws),
    GoFOWReset: (ws) => handleGoFowReset(ws),
    GoFowReset: (ws) => handleGoFowReset(ws),
    GoSBS: (ws) => handleGoSBS(ws),
    GoSBS_SCBS: (ws) => handleGoSBS_SCBS(ws),
    GoSBS_SCBS_J36IPM: (ws) => handleGoSBS_SCBS_J36IPM(ws),
    SetSCBS_J36IPM: (ws) => handleGoSBS_SCBS_J36IPM(ws),
    GoFOW: (ws) => handleGoFOW(ws),
    SelectBSMBuzzerVolume: (ws) => handleOpenSafetyContext(ws, 'BSMVolume'),
    SelectBSMSystem: (ws) => handleOpenSafetyContext(ws, 'BSMSystem'),
    SelectLaneDepartureWarning: (ws) => handleOpenSafetyContext(ws, 'LDWS'),
    GoLDWSTiming: (ws) => handleOpenSafetyContext(ws, 'LDWSTiming'),
    GoLDWSReset: (ws) => handleGoLdwsReset(ws),
    GoLAS: (ws) => handleOpenSafetyContext(ws, 'LAS'),
    GoLASTiming: (ws) => handleOpenSafetyContext(ws, 'LASTiming'),
    GoLASSound: (ws) => handleOpenSafetyContext(ws, 'LASSound'),
    GoLASReset: (ws) => handleGoLasReset(ws),
    GoMRCC: (ws) => handleOpenSafetyContext(ws, 'MRCC'),
    SelectSpeedLimitInfo: (ws) => handleSelectSpeedLimitInfo(ws),
    SelectSLSign: (ws) => handleOpenSafetyContext(ws, 'SLSign'),
    SelectSLCaution: (ws) => handleOpenSafetyContext(ws, 'SLCaution'),
    SelectCautionSpeed: (ws) => handleOpenSafetyContext(ws, 'CautionSpeed'),
    SelectSPIReset: (ws) => handleGoSliReset(ws),
    GoCamera360View: (ws) => handleOpenSafetyContext(ws, 'Camera360View'),
    GoDoorLock: (ws) => handleGoDoorLock(ws),
    GoKeylessLockBeepVol: (ws) => handleGoKeylessLockBeepVol(ws),
    GoDoorRelockTime: (ws) => handleGoDoorRelockTime(ws),
    GoDoorLockReset: (ws) => handleGoDoorLockReset(ws),
    GoTurnSettings: (ws) => handleGoTurnSettings(ws),
    GoTurnReset: (ws) => handleGoTurnReset(ws),
    Set3FlashTurnSignal: (ws, params, _uiaId, eventId) =>
        handleTurnSettingsEvent(ws, eventId, params),
    SetTurnSignalIndicatorVolume: (ws, params, _uiaId, eventId) =>
        handleTurnSettingsEvent(ws, eventId, params),
    GoLighting: (ws) => handleGoLighting(ws),
    SelectInteriorLightTimeoutDoorOpen: (ws) =>
        handleOpenLightingContext(ws, 'IntLightTimeoutDoorOpen'),
    SelectInteriorLightTimeoutDoorClosed: (ws) =>
        handleOpenLightingContext(ws, 'IntLightTimeoutDoorClosed'),
    SelectHeadlightOffTimer: (ws) => handleOpenLightingContext(ws, 'HeadlightOffTimer'),
    GoCHLT: (ws) => handleOpenLightingContext(ws, 'CHLT'),
    GoAutoHeadlightOn: (ws) => handleOpenLightingContext(ws, 'AutoHeadlightOn'),
    SelectILB: (ws) => handleOpenLightingContext(ws, 'IntLightingBrightness'),
    GoLightingReset: (ws) => handleGoLightingReset(ws),
    SetHBC: (ws, params, _uiaId, eventId) => handleLightingSettingsEvent(ws, eventId, params),
    SetAFS: (ws, params, _uiaId, eventId) => handleLightingSettingsEvent(ws, eventId, params),
    SetHeadlightOnWarning: (ws, params, _uiaId, eventId) =>
        handleLightingSettingsEvent(ws, eventId, params),
    SetHeadlightOffTimer: (ws, params, _uiaId, eventId) =>
        handleLightingSettingsEvent(ws, eventId, params),
    SetCHLT: (ws, params, _uiaId, eventId) => handleLightingSettingsEvent(ws, eventId, params),
    SetLHL: (ws, params, _uiaId, eventId) => handleLightingSettingsEvent(ws, eventId, params),
    SetDaytimeRunningLights: (ws, params, _uiaId, eventId) =>
        handleLightingSettingsEvent(ws, eventId, params),
    SetAutoHeadlightSensitivity: (ws, params, _uiaId, eventId) =>
        handleLightingSettingsEvent(ws, eventId, params),
    SetInteriorLightTimeoutDoorOpen: (ws, params, _uiaId, eventId) =>
        handleLightingSettingsEvent(ws, eventId, params),
    SetInteriorLightTimeoutDoorClosed: (ws, params, _uiaId, eventId) =>
        handleLightingSettingsEvent(ws, eventId, params),
    SetILB: (ws, params, _uiaId, eventId) => handleLightingSettingsEvent(ws, eventId, params),
    SetDRSS: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetDRSSDistance: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetSBS: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetSBSDistance: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetSBSBuzzerVolume: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetSCBS: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetSCBSMode_J36IPM: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetSCBSDistance_J36IPM: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetFOW: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetFOWDistance: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetFOWBuzzerVolume: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetRainSensingWiper: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetBSMBuzzerVolume: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetBSMSystem: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetBSMVolume: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetLDWSTiming: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetLDWSWarning: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetBuzzerSetting: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetLASSound: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetLDWSBuzzerVolume: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetLDWSRumbleVolume: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetLASSoundVol: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetLASIntervention: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetLASAlert: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetMRCCDistanceControl: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetDA: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetParkingSensor: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetSLC: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetCautionSpeed: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetSLS_HUD: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetSLS_WHUD: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetSLS_Center: (ws, params, _uiaId, eventId) => handleSafetySettingsEvent(ws, eventId, params),
    SetTVMAutoViewStart: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetTVMVehiclePathLine: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetTVMFrontViewDisplay: (ws, params, _uiaId, eventId) =>
        handleSafetySettingsEvent(ws, eventId, params),
    SetAutoDoorLockAT6: (ws, params, _uiaId, eventId) =>
        handleVehicleSettingsEvent(ws, eventId, params),
    SetKeylessLockBeepVol: (ws, params, _uiaId, eventId) =>
        handleVehicleSettingsEvent(ws, eventId, params),
    SetAutoRelockTimer: (ws, params, _uiaId, eventId) =>
        handleVehicleSettingsEvent(ws, eventId, params),
    SetUnlockMode: (ws, params, _uiaId, eventId) => handleVehicleSettingsEvent(ws, eventId, params),
    SetWalkAwayLock: (ws, params, _uiaId, eventId) =>
        handleVehicleSettingsEvent(ws, eventId, params),
    SetHandsFreeLiftgate: (ws, params, _uiaId, eventId) =>
        handleVehicleSettingsEvent(ws, eventId, params),
    SetSpeedAlarmOnOff: (ws, params, _uiaId, eventId) =>
        handleVehicleSettingsEvent(ws, eventId, params),
    SetSpeedAlarm: (ws, params, _uiaId, eventId) => handleVehicleSettingsEvent(ws, eventId, params),
    GoUnlockMode: (ws) => handleGoUnlockMode(ws),
    GoDoorLockMode: (ws) => handleGoDoorLockMode(ws)
};

// Dialogs this application answers for the shared Global.Yes / Global.No, as [flag, handler]
// in the order they are tried.
const dialogAnswers = {
    yes: [
        ['hudResetConfirmActive', handleHudResetYes],
        ['hudDisplayInfoResetConfirmActive', handleDisplayInfoResetYes],
        ['doorLockResetConfirmActive', handleDoorLockResetYes],
        ['turnResetConfirmActive', handleTurnResetYes],
        ['lightingResetConfirmActive', handleLightingResetYes],
        ['drssResetConfirmActive', handleDrssResetYes],
        ['sbsJ36IpmResetConfirmActive', handleSbsJ36IpmResetYes],
        ['sbsResetConfirmActive', handleSbsResetYes],
        ['fowResetConfirmActive', handleFowResetYes],
        ['ldwsResetConfirmActive', handleLdwsResetYes],
        ['lasResetConfirmActive', handleLasResetYes],
        ['sliResetConfirmActive', handleSliResetYes]
    ],
    no: [
        ['hudResetConfirmActive', handleHudResetNo],
        ['hudDisplayInfoResetConfirmActive', handleDisplayInfoResetNo],
        ['doorLockResetConfirmActive', handleDoorLockResetNo],
        ['turnResetConfirmActive', handleTurnResetNo],
        ['lightingResetConfirmActive', handleLightingResetNo],
        ['drssResetConfirmActive', handleDrssResetNo],
        ['sbsJ36IpmResetConfirmActive', handleSbsJ36IpmResetNo],
        ['sbsResetConfirmActive', handleSbsResetNo],
        ['fowResetConfirmActive', handleFowResetNo],
        ['ldwsResetConfirmActive', handleLdwsResetNo],
        ['lasResetConfirmActive', handleLasResetNo],
        ['sliResetConfirmActive', handleSliResetNo]
    ]
};

// Going back closes the dialog on top of the stack, so its flags must be cleared.
function closeDialogsOf(top) {
    if (top.uiaId !== 'vehsettings') {
        return;
    }
    if (top.ctxtId === 'DRSSReset') dialogs.drssResetConfirmActive = false;
    if (top.ctxtId === 'SBSReset') dialogs.sbsResetConfirmActive = false;
    if (top.ctxtId === 'SBS_SCBSReset_J36IPM') dialogs.sbsJ36IpmResetConfirmActive = false;
    if (top.ctxtId === 'FOWReset') dialogs.fowResetConfirmActive = false;
    if (top.ctxtId === 'LDWSReset') dialogs.ldwsResetConfirmActive = false;
    if (top.ctxtId === 'LASReset') {
        dialogs.lasResetConfirmActive = false;
        dialogs.lasResetProgressActive = false;
    }
    if (top.ctxtId === 'SLIReset') {
        dialogs.sliResetConfirmActive = false;
        dialogs.sliResetProgressActive = false;
    }
}

module.exports = {
    uiaId: 'vehsettings',
    dialogs: dialogs,
    dialogAnswers: dialogAnswers,
    closeDialogsOf: closeDialogsOf,
    events: events,
    sendVehicleFeatureInstalled: sendVehicleFeatureInstalled,
    sendVehicleCapabilityState: sendVehicleCapabilityState,
    sendHudType: sendHudType,
    sendNavigationAvailability: sendNavigationAvailability,
    sendIgnitionStatus: sendIgnitionStatus,
    sendHudState: sendHudState,
    sendSafetyState: sendSafetyState,
    handleSafetySettingsEvent: handleSafetySettingsEvent,
    handleGoSBS: handleGoSBS,
    handleGoSBS_SCBS: handleGoSBS_SCBS,
    handleGoSBS_SCBS_J36IPM: handleGoSBS_SCBS_J36IPM,
    handleGoFOW: handleGoFOW,
    handleOpenSafetyContext: handleOpenSafetyContext,
    handleSelectSpeedLimitInfo: handleSelectSpeedLimitInfo,
    handleGoDRSSReset: handleGoDRSSReset,
    handleDrssResetNo: handleDrssResetNo,
    handleDrssResetYes: handleDrssResetYes,
    handleGoSbsReset: handleGoSbsReset,
    handleGoSbsJ36IpmReset: handleGoSbsJ36IpmReset,
    handleSbsJ36IpmResetNo: handleSbsJ36IpmResetNo,
    handleSbsJ36IpmResetYes: handleSbsJ36IpmResetYes,
    handleSbsResetNo: handleSbsResetNo,
    handleSbsResetYes: handleSbsResetYes,
    handleGoFowReset: handleGoFowReset,
    handleFowResetNo: handleFowResetNo,
    handleFowResetYes: handleFowResetYes,
    handleGoLdwsReset: handleGoLdwsReset,
    handleLdwsResetNo: handleLdwsResetNo,
    handleLdwsResetYes: handleLdwsResetYes,
    handleGoLasReset: handleGoLasReset,
    handleLasResetNo: handleLasResetNo,
    handleLasResetYes: handleLasResetYes,
    handleGoSliReset: handleGoSliReset,
    handleSliResetNo: handleSliResetNo,
    handleSliResetYes: handleSliResetYes,
    handleHudEvent: handleHudEvent,
    handleGoHudReset: handleGoHudReset,
    handleHudResetNo: handleHudResetNo,
    handleHudResetYes: handleHudResetYes,
    handleDisplayInfoReset: handleDisplayInfoReset,
    handleDisplayInfoResetNo: handleDisplayInfoResetNo,
    handleDisplayInfoResetYes: handleDisplayInfoResetYes,
    handleGoDoorLock: handleGoDoorLock,
    handleGoUnlockMode: handleGoUnlockMode,
    handleGoDoorLockMode: handleGoDoorLockMode,
    handleGoKeylessLockBeepVol: handleGoKeylessLockBeepVol,
    handleGoDoorRelockTime: handleGoDoorRelockTime,
    sendDoorLockState: sendDoorLockState,
    sendSpeedAlarmState: sendSpeedAlarmState,
    handleVehicleSettingsEvent: handleVehicleSettingsEvent,
    handleGoDoorLockReset: handleGoDoorLockReset,
    handleDoorLockResetNo: handleDoorLockResetNo,
    handleDoorLockResetYes: handleDoorLockResetYes,
    handleGoTurnSettings: handleGoTurnSettings,
    sendTurnSettingsState: sendTurnSettingsState,
    handleTurnSettingsEvent: handleTurnSettingsEvent,
    handleGoTurnReset: handleGoTurnReset,
    handleTurnResetNo: handleTurnResetNo,
    handleTurnResetYes: handleTurnResetYes,
    sendLightingState: sendLightingState,
    handleGoLighting: handleGoLighting,
    handleOpenLightingContext: handleOpenLightingContext,
    handleLightingSettingsEvent: handleLightingSettingsEvent,
    handleGoLightingReset: handleGoLightingReset,
    handleLightingResetNo: handleLightingResetNo,
    handleLightingResetYes: handleLightingResetYes
};
