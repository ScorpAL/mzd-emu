const protocol = require('../protocol');
const sendContextChange = protocol.sendContextChange;
const settings = require('../services/settings');
const vehicleState = require('../services/vehicleState');
const logger = require('../../logger');

function sendMsg(ws, msgId, payload) {
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'netmgmt',
        msgId: msgId,
        params: { payload: payload }
    });
    ws.send(msg);
    logger.debug('netmgmt', 'Sent message msgId=%s', msgId);
}

function sendWifiState(ws) {
    sendMsg(ws, 'WifiMode', { mode: settings.currentSettings.wifiMode });
    sendMsg(ws, 'WifiStatus', {
        onOffState: settings.currentSettings.wifiMode === 1 ? 1 : 0,
        connectedState: 0,
        transmissionState: 0,
        signalStrength: 0
    });
    sendMsg(ws, 'ScannedNetworksList', { size: 0, list: [] });
    sendMsg(ws, 'RememberedNetworksList', { size: 0, list: [] });
}

function handleSelectNetworkManagement(ws) {
    sendWifiState(ws);
    if (vehicleState.current().derived.headUnit.wirelessCarPlayAvailable) {
        sendContextChange(ws, 'netmgmt', 'NetworkOptionsOffAP');
    } else {
        sendContextChange(ws, 'netmgmt', 'NetworkOptions');
    }
}

function handleSetWifiConnection(ws, params) {
    const offOn = params && params.payload ? params.payload.offOn : 0;
    settings.currentSettings.wifiMode = offOn === 1 ? 1 : 0;
    settings.saveUserSettings();
    sendWifiState(ws);
}

function handleSelectNetworkConnection(ws) {
    const ctxtId = vehicleState.current().derived.headUnit.wirelessCarPlayAvailable
        ? 'Mode2'
        : 'Mode3';
    sendContextChange(ws, 'netmgmt', ctxtId);
}

function handleSelectWifiMode(ws, params) {
    if (params && params.payload && params.payload.wifiMode != null) {
        settings.currentSettings.wifiMode = params.payload.wifiMode;
        settings.saveUserSettings();
        sendWifiState(ws);
    }
}

// Events of this application (see docs/NATIVE_MAP.md), dispatched by eventId.
const events = {
    SelectNetworkManagement: (ws) => handleSelectNetworkManagement(ws),
    SetWifiConnection: (ws, params) => handleSetWifiConnection(ws, params),
    SelectNetworkConnection: (ws) => handleSelectNetworkConnection(ws),
    SelectWifiMode: (ws, params) => handleSelectWifiMode(ws, params)
};

module.exports = {
    uiaId: 'netmgmt',
    events: events,
    sendWifiState: sendWifiState,
    handleSelectNetworkManagement: handleSelectNetworkManagement,
    handleSetWifiConnection: handleSetWifiConnection,
    handleSelectNetworkConnection: handleSelectNetworkConnection,
    handleSelectWifiMode: handleSelectWifiMode
};
