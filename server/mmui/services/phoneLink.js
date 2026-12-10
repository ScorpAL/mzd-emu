const settings = require('./settings');
const mediaInputs = require('./mediaInputs');

// The phone as the head unit sees it. The firmware decides "is a phone connected" in the system
// application: UIA_SYSTEM_IsAudioNotConnected (the audio profile of the phone,
// uiaSystem_phoneAudioProfileConnStatus, set by the event StatusUpdateAudioConnection) selects
// UIA_SYSTEM_JumpToNoDevice. The emulator has two inputs for it: the Bluetooth switch of the head
// unit (settings) and the link of the mock phone (mediaInputs, which starts from the vehicle
// profile, signals.phone.bluetoothConnected): the phone is connected only when both are On.
//
// Used by everything that depends on a connected phone: the Stitcher and BT audio entries of the
// Entertainment list, the status bar, the Bluetooth device list.

// Emulator choice: the one phone the emulator has is called like this in the Bluetooth device
// list (it was the label there before this module existed; EC 35).
const DEVICE_NAME = 'Mock Phone';

function isConnected() {
    return settings.currentSettings.bluetooth === 'On' && mediaInputs.getState().phoneConnected;
}

function deviceName() {
    return DEVICE_NAME;
}

module.exports = { isConnected: isConnected, deviceName: deviceName };
