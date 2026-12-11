const protocol = require('../protocol');
const sendContextChange = protocol.sendContextChange;
const navigationState = require('../state/navigationState');
const settings = require('../services/settings');
const logger = require('../../logger');

// Dialog state of this application (what the shared Global.Yes / Global.No answer, see commonApp.js).
const dialogs = {
    schedMaintResetConfirmActive: false,
    schedMaintResetContext: null,
    schedMaintOffConfirmActive: false,
    schedMaintOffContext: null
};

function sendMsg(ws, msgId, payload) {
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'schedmaint',
        msgId: msgId,
        params: { payload: payload }
    });
    ws.send(msg);
    logger.debug('schedmaint', 'Sent message msgId=%s', msgId);
}

function sendMaintenanceState(ws) {
    const current = settings.currentSettings;

    sendMsg(ws, 'SchedMaintCMUModelType', {
        schedMaintCMUModelType: {
            ModelType: 'New',
            CMUModel: 1
        }
    });
    sendMsg(ws, 'MaintenanceListData', {
        MaintenanceList: {
            Disp_distance: true,
            Oil_setting_disp: 'Manual_Only',
            DistIncr_scale: 500,
            DistIncr_scale_mile: 250,
            TimeIncr_scale: 1,
            DistanceDue_KM: 0,
            DistanceDue_MILE: 0,
            TimeDue: 0,
            SchedMaintsetDistDefault: current.schedMaintDistance,
            SchedMntSetTimeDefault: current.schedMaintTime,
            TireRotationSetDistDefault: current.tireRotationDistance,
            OilSetDistDefault: current.oilMaintDistance,
            ScdMaintSetting: current.schedMaintSetting,
            TireRotationSetting: current.tireRotationSetting,
            OilChangeSetting: current.oilMaintSetting,
            Unit: 'KM'
        }
    });
    sendMsg(ws, 'SettingMessage', {
        settingmessage: {
            SMSetting: current.schedMaintSetting,
            TRSetting: current.tireRotationSetting,
            OilSetting: current.oilMaintSetting
        }
    });
    sendMsg(ws, 'SchedMaintSetting', { schedmaintsetting: current.schedMaintSetting });
    sendMsg(ws, 'TireRotationSetting', { tirerotationsetting: current.tireRotationSetting });
    sendMsg(ws, 'OilMaintSetting', { oilmaintsetting: current.oilMaintSetting });
    sendMsg(ws, 'SchedMaintDistRemaining', {
        schedmaintdistance: { Distance: current.schedMaintDistance, Unit: 'KM' }
    });
    sendMsg(ws, 'SchedMaintTimeRemaining', { schedmaintTime: current.schedMaintTime });
    sendMsg(ws, 'TireRotationDistRemaining', {
        tirerotationdistance: { Distance: current.tireRotationDistance, Unit: 'KM' }
    });
    sendMsg(ws, 'OilMaintenanceDistanceChange', {
        distance: { Distance: current.oilMaintDistance, Unit: 'KM' }
    });
    sendMsg(ws, 'OilLife', { oillife: { oillifeValue: 80, oillifeCountDown: null } });
    sendMsg(ws, 'SchedMaintDue', {
        schedmaintdue: {
            VWM_ScheduleMaintDue: 0,
            status: false,
            VWM_SchedMaintDue_J78: 0
        }
    });
}

function handleSelectSchedMaint(ws) {
    sendMaintenanceState(ws);
    sendContextChange(ws, 'schedmaint', 'MaintenanceList');
}

function handleSelectScheduledMaintenance(ws) {
    sendMaintenanceState(ws);
    sendContextChange(ws, 'schedmaint', 'ScheduledMaintenanceDetail');
}

function handleSelectTireRotation(ws) {
    sendMaintenanceState(ws);
    sendContextChange(ws, 'schedmaint', 'TireRotationDetail');
}

function handleSelectOilChange(ws) {
    sendMaintenanceState(ws);
    sendContextChange(ws, 'schedmaint', 'OilChangeDetail');
}

function handleSelectSettingInterval(ws, params) {
    const value = params && params.payload ? params.payload.settingValue : null;
    if (value === 'On' || value === 'Off') {
        handleSelectSettingIntervalValue(ws, params);
        return;
    }
    sendMaintenanceState(ws);
    sendContextChange(ws, 'schedmaint', 'SettingInterval');
}

function getTopContextId() {
    if (!navigationState.goBackStack.length) {
        return null;
    }
    return navigationState.goBackStack[navigationState.goBackStack.length - 1].ctxtId;
}

function returnToPreviousContext(ws) {
    const topContextId = getTopContextId();
    if (
        navigationState.goBackStack.length > 1 &&
        (topContextId === 'ConfirmReset' || topContextId === 'ConfirmOff')
    ) {
        navigationState.goBackStack.pop();
    }
    const context = navigationState.goBackStack[navigationState.goBackStack.length - 1];
    if (context) {
        sendMaintenanceState(ws);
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

function handleSelectReset(ws) {
    const contextId = getTopContextId();
    if (
        contextId !== 'ScheduledMaintenanceDetail' &&
        contextId !== 'TireRotationDetail' &&
        contextId !== 'OilChangeDetail'
    ) {
        return;
    }
    dialogs.schedMaintResetConfirmActive = true;
    dialogs.schedMaintResetContext = contextId;
    sendContextChange(ws, 'schedmaint', 'ConfirmReset');
}

function handleSelectOff(ws, contextId) {
    dialogs.schedMaintOffConfirmActive = true;
    dialogs.schedMaintOffContext = contextId;
    sendContextChange(ws, 'schedmaint', 'ConfirmOff');
}

function handleOffNo(ws) {
    dialogs.schedMaintOffConfirmActive = false;
    dialogs.schedMaintOffContext = null;
    returnToPreviousContext(ws);
}

function handleOffYes(ws) {
    const contextId = dialogs.schedMaintOffContext;
    dialogs.schedMaintOffConfirmActive = false;
    dialogs.schedMaintOffContext = null;

    if (contextId === 'ScheduledMaintenanceDetail') {
        settings.currentSettings.schedMaintSetting = 'Off';
    } else if (contextId === 'TireRotationDetail') {
        settings.currentSettings.tireRotationSetting = 'Off';
    } else if (contextId === 'OilChangeDetail') {
        settings.currentSettings.oilMaintSetting = 'Off';
    }
    settings.saveUserSettings();
    returnToPreviousContext(ws);
}

function handleResetNo(ws) {
    dialogs.schedMaintResetConfirmActive = false;
    dialogs.schedMaintResetContext = null;
    returnToPreviousContext(ws);
}

// The Reset of a maintenance detail screen (UIA_SCHEDMAINT_ResetSchedMaint / ResetSettingType,
// libjciuiaschedmaint.so) only calls UIA_SCHEDMAINT_dbus_Reset_Req, which sends VWM_SchMntResetRq(type)
// to the vehicle status monitor: the counter of the car starts again. It writes no setting (the On/Off
// state and the intervals stay as the user set them, analysis 33). The emulator has no counter: the
// remaining values it reports are the intervals, which is what a counter that has just been reset shows.
// So nothing changes here; the screen is shown again with the settings as they are.
function handleResetYes(ws) {
    dialogs.schedMaintResetConfirmActive = false;
    dialogs.schedMaintResetContext = null;
    returnToPreviousContext(ws);
}

function handleSetSchedMaintOnOff(ws, params) {
    const value = params && params.payload ? params.payload.schedMaint : null;
    if (value === 'Off') {
        handleSelectOff(ws, 'ScheduledMaintenanceDetail');
    } else if (value === 'On') {
        settings.currentSettings.schedMaintSetting = value;
        settings.saveUserSettings();
        sendMaintenanceState(ws);
    }
}

function handleSetTireRotationOnOff(ws, params) {
    const value = params && params.payload ? params.payload.tireRotation : null;
    if (value === 'Off') {
        handleSelectOff(ws, 'TireRotationDetail');
    } else if (value === 'On') {
        settings.currentSettings.tireRotationSetting = value;
        settings.saveUserSettings();
        sendMaintenanceState(ws);
    }
}

// The oil change "Setting Interval" value, from SetOilChange (oilChange) or from the On/Off
// checkbox of SelectSettingInterval (settingValue). Off asks first; the others apply at once.
function applyOilChangeSetting(ws, value) {
    if (value === 'Off') {
        handleSelectOff(ws, 'OilChangeDetail');
    } else if (value === 'Fixed' || value === 'Flexible' || value === 'On') {
        settings.currentSettings.oilMaintSetting = value;
        settings.saveUserSettings();
        sendMaintenanceState(ws);
    }
}

function handleSelectSettingIntervalValue(ws, params) {
    applyOilChangeSetting(ws, params && params.payload ? params.payload.settingValue : null);
}

function handleSetOilChange(ws, params) {
    applyOilChangeSetting(ws, params && params.payload ? params.payload.oilChange : null);
}

// The GUI sends the number of months (1 to 36) when the user moves the interval from 30 days up; it
// sends nothing for a number of days below 30 (schedmaintApp.js, case SetTimeValue: _newTimeValue 0).
// The setting is kept in days, as the GUI reads it back (_setTimeData divides by 30).
const DAYS_PER_MONTH = 30;

function handleSetTimeValue(ws, params) {
    const months = params && params.payload ? Number(params.payload.TimeValue) : NaN;
    if (Number.isInteger(months) && months > 0 && months <= 36) {
        settings.currentSettings.schedMaintTime = months * DAYS_PER_MONTH;
        settings.saveUserSettings();
    }
    sendMaintenanceState(ws);
}

function handleSetDistanceValue(ws, params, currentContextId) {
    const value = params && params.payload ? Number(params.payload.DistanceValue) : NaN;
    let contextId = currentContextId;
    if (!contextId && navigationState.goBackStack.length) {
        contextId = navigationState.goBackStack[navigationState.goBackStack.length - 1].ctxtId;
    }
    if (!Number.isFinite(value) || value < 0) {
        return;
    }

    if (contextId === 'ScheduledMaintenanceDetail') {
        settings.currentSettings.schedMaintDistance = value;
        settings.saveUserSettings();
        sendMsg(ws, 'SchedMaintDistRemaining', {
            schedmaintdistance: { Distance: value, Unit: 'KM' }
        });
    } else if (contextId === 'TireRotationDetail') {
        settings.currentSettings.tireRotationDistance = value;
        settings.saveUserSettings();
        sendMsg(ws, 'TireRotationDistRemaining', {
            tirerotationdistance: { Distance: value, Unit: 'KM' }
        });
    } else if (contextId === 'OilChangeDetail') {
        settings.currentSettings.oilMaintDistance = value;
        settings.saveUserSettings();
        sendMsg(ws, 'OilMaintenanceDistanceChange', {
            distance: { Distance: value, Unit: 'KM' }
        });
    }
}

// Events of this application (see docs/NATIVE_MAP.md), dispatched by eventId.
const events = {
    SelectScheduledMaintenance: (ws) => handleSelectScheduledMaintenance(ws),
    SelectTireRotation: (ws) => handleSelectTireRotation(ws),
    SelectOilChange: (ws) => handleSelectOilChange(ws),
    SelectSettingInterval: (ws, params) => handleSelectSettingInterval(ws, params),
    SetSchedMaintOnOff: (ws, params) => handleSetSchedMaintOnOff(ws, params),
    SetTireRotationOnOff: (ws, params) => handleSetTireRotationOnOff(ws, params),
    SetOilChange: (ws, params) => handleSetOilChange(ws, params),
    SetTimeValue: (ws, params) => handleSetTimeValue(ws, params),
    SetDistanceValue: (ws, params) =>
        handleSetDistanceValue(ws, params, params && params.currentContextId)
};

// Dialogs this application answers for the shared Global.Yes / Global.No, as [flag, handler]
// in the order they are tried.
const dialogAnswers = {
    yes: [
        ['schedMaintResetConfirmActive', handleResetYes],
        ['schedMaintOffConfirmActive', handleOffYes]
    ],
    no: [
        ['schedMaintResetConfirmActive', handleResetNo],
        ['schedMaintOffConfirmActive', handleOffNo]
    ]
};

// Going back closes the dialog on top of the stack, so its flags must be cleared.
function closeDialogsOf(top) {
    if (top.uiaId === 'schedmaint' && top.ctxtId === 'ConfirmReset') {
        dialogs.schedMaintResetConfirmActive = false;
        dialogs.schedMaintResetContext = null;
    }
    if (top.uiaId === 'schedmaint' && top.ctxtId === 'ConfirmOff') {
        dialogs.schedMaintOffConfirmActive = false;
        dialogs.schedMaintOffContext = null;
    }
}

module.exports = {
    uiaId: 'schedmaint',
    dialogs: dialogs,
    dialogAnswers: dialogAnswers,
    closeDialogsOf: closeDialogsOf,
    events: events,
    sendMaintenanceState: sendMaintenanceState,
    handleSelectSchedMaint: handleSelectSchedMaint,
    handleSelectScheduledMaintenance: handleSelectScheduledMaintenance,
    handleSelectTireRotation: handleSelectTireRotation,
    handleSelectOilChange: handleSelectOilChange,
    handleSelectSettingInterval: handleSelectSettingInterval,
    handleSelectReset: handleSelectReset,
    handleResetNo: handleResetNo,
    handleResetYes: handleResetYes,
    handleOffNo: handleOffNo,
    handleOffYes: handleOffYes,
    handleSetSchedMaintOnOff: handleSetSchedMaintOnOff,
    handleSetTireRotationOnOff: handleSetTireRotationOnOff,
    handleSelectSettingIntervalValue: handleSelectSettingIntervalValue,
    handleSetOilChange: handleSetOilChange,
    handleSetTimeValue: handleSetTimeValue,
    handleSetDistanceValue: handleSetDistanceValue
};
