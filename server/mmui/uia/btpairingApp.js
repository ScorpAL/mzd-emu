const protocol = require('../protocol');
const sendContextChange = protocol.sendContextChange;
const settings = require('../services/settings');
const phoneLink = require('../services/phoneLink');
const mediaInputs = require('../services/mediaInputs');
const statusMenu = require('../services/statusMenu');
const navigationState = require('../state/navigationState');
const logger = require('../../logger');

function sendMsg(ws, msgId, payload) {
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'btpairing',
        msgId: msgId,
        params: { payload: payload }
    });
    ws.send(msg);
    logger.debug('btpairing', 'Sent message msgId=%s', msgId);
}

function bluetoothStatusPayload(listItem) {
    return {
        pairedDeviceList: {
            status: settings.currentSettings.bluetooth === 'On' ? 1 : 0,
            listItem: listItem || []
        }
    };
}

function sendBluetoothState(ws) {
    sendMsg(ws, 'BTStatusAndList', bluetoothStatusPayload([]));
    sendMsg(ws, 'DeviceInfo', {
        DeviceInfoMsg: {
            deviceName: 'Mazda',
            deviceAddress: '00:00:00:00:00:00',
            pairCode: '0000'
        }
    });
    sendMsg(ws, 'CarPlayConnectionStatus', { isCarPlayConnected: 0 });
    sendMsg(ws, 'AndroidAutoConnectionStatus', { isAndroidAutoConnected: false });
}

function handleSelectBluetooth(ws) {
    sendBluetoothState(ws);
    sendContextChange(ws, 'btpairing', 'BTConnectionManager');
}

function handleSelectBluetoothSettings(ws) {
    sendBluetoothState(ws);
    sendContextChange(ws, 'btpairing', 'BluetoothSettings');
}

function handleToggleBluetooth(ws, enabled) {
    settings.currentSettings.bluetooth = enabled ? 'On' : 'Off';
    settings.saveUserSettings();
    sendBluetoothState(ws);
    // The Bluetooth item of the Entertainment list depends on it (emulator choice, EC 29).
    statusMenu.refresh();
    refreshPhoneStatus();
}

function handleAddNewDevice(ws) {
    sendBluetoothState(ws);
    sendContextChange(ws, 'btpairing', 'Discoverable');
}

function handleCancel(ws) {
    const currentContext = navigationState.goBackStack[navigationState.goBackStack.length - 1];
    if (
        !currentContext ||
        currentContext.uiaId !== 'btpairing' ||
        currentContext.ctxtId !== 'Discoverable' ||
        navigationState.goBackStack.length < 2
    ) {
        return false;
    }

    navigationState.goBackStack.pop();
    const previousContext = navigationState.goBackStack[navigationState.goBackStack.length - 1];
    sendContextChange(
        ws,
        previousContext.uiaId,
        previousContext.ctxtId,
        previousContext.params,
        previousContext.contextSeq,
        true
    );
    logger.info('btpairing', 'Cancelled discoverable mode');
    return true;
}

// Connections that get the phone's status bar icons, kept up to date while they are open.
const statusClients = new Set();

// Report the emulator's mock phone to the status bar.
function sendPhoneConnectedStatus(ws) {
    if (!statusClients.has(ws)) {
        statusClients.add(ws);
        if (typeof ws.once === 'function') {
            ws.once('close', () => statusClients.delete(ws));
        }
    }
    const bluetoothOn = settings.currentSettings.bluetooth === 'On';
    // The mock phone is in the list while Bluetooth is On, but it is connected only when its own link is up
    // (services/phoneLink.js).
    const phoneConnected = phoneLink.isConnected();
    ws.send(
        JSON.stringify({
            msgType: 'msg',
            uiaId: 'btpairing',
            msgId: 'BTStatusAndList',
            params: {
                payload: {
                    pairedDeviceList: {
                        status: bluetoothOn ? 1 : 0,
                        listItem: bluetoothOn
                            ? [
                                  {
                                      itemLabel: phoneLink.deviceName(),
                                      status: phoneConnected ? 1 : 0,
                                      connect_disconnect_Success: phoneConnected ? 1 : 0
                                  }
                              ]
                            : []
                    }
                }
            }
        })
    );

    ws.send(
        JSON.stringify({
            msgType: 'msg',
            uiaId: 'btpairing',
            msgId: 'SignalStrengthStatus',
            params: {
                payload: {
                    signalStrengthValue: phoneConnected ? mediaInputs.getState().phoneSignal : -1
                }
            }
        })
    );

    ws.send(
        JSON.stringify({
            msgType: 'msg',
            uiaId: 'btpairing',
            msgId: 'PhoneChargingStatus',
            params: {
                payload: { phoneCharging: phoneConnected && mediaInputs.getState().phoneCharging }
            }
        })
    );

    ws.send(
        JSON.stringify({
            msgType: 'msg',
            uiaId: 'btpairing',
            msgId: 'BatteryStatus',
            params: {
                payload: {
                    currValue: phoneConnected ? mediaInputs.getState().phoneBattery : 0,
                    PhoneBatteryStatusAvailable: phoneConnected
                }
            }
        })
    );
}

// The phone's link or the Bluetooth setting changed: the status bar icons follow.
function refreshPhoneStatus() {
    statusClients.forEach((ws) => sendPhoneConnectedStatus(ws));
}

mediaInputs.onChange(refreshPhoneStatus);

// Events of this application (see docs/NATIVE_MAP.md), dispatched by eventId.
const events = {
    SelectBluetooth: (ws) => handleSelectBluetooth(ws),
    SelectBluetoothSettings: (ws) => handleSelectBluetoothSettings(ws),
    ToggleBluetoothOn: (ws) => handleToggleBluetooth(ws, true),
    ToggleBluetoothOff: (ws) => handleToggleBluetooth(ws, false),
    AddNewDevice: (ws) => handleAddNewDevice(ws)
};

module.exports = {
    uiaId: 'btpairing',
    events: events,
    sendPhoneConnectedStatus: sendPhoneConnectedStatus,
    sendBluetoothState: sendBluetoothState,
    handleSelectBluetooth: handleSelectBluetooth,
    handleSelectBluetoothSettings: handleSelectBluetoothSettings,
    handleToggleBluetooth: handleToggleBluetooth,
    handleAddNewDevice: handleAddNewDevice,
    handleCancel: handleCancel
};
