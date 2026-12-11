const vehicleState = require('./vehicleState');

// The two physical inputs of the entertainment sources that the emulator fakes: the phone link
// (is the phone connected over Bluetooth) and the AUX socket (is something plugged in). The
// emulator controls panel sets them (controlPanel.js). They are not part of the vehicle profile,
// which stays as it was loaded.
//
// Until the panel sets one, the phone follows the profile (signals.phone.bluetoothConnected, a
// typical start state), and AUX is unplugged (logs from a real car: onAuxStatus = 0).
let phoneOverride = null;
let auxPlugged = false;
// The phone's signal and battery levels shown in the status bar. In the firmware the phone's Bluetooth
// service (svcjcibthf.so, bthf_ScaleBatteryLevel) scales the battery to 0..4 (icons IcnSbBatt_00 red
// empty to 04 white full); the signal is passed on as the phone reports it, 0..5 (IcnSbPhoneSignal_00
// to 05). IcnSbBatt_05 is the green "charging" icon: the GUI shows it for the PhoneChargingStatus
// message, so charging is a switch of its own. The start levels are an emulator choice.
const SIGNAL_MAX = 5;
const BATTERY_MAX = 4;
const START_SIGNAL = 4;
const START_BATTERY = BATTERY_MAX;
let phoneSignal = START_SIGNAL;
let phoneBattery = START_BATTERY;
let phoneCharging = false;
const listeners = new Set();

function getState() {
    return {
        phoneConnected:
            phoneOverride === null
                ? vehicleState.current().profile.signals.phone.bluetoothConnected
                : phoneOverride,
        auxPlugged: auxPlugged,
        phoneSignal: phoneSignal,
        phoneBattery: phoneBattery,
        phoneCharging: phoneCharging
    };
}

function notify() {
    const state = getState();
    listeners.forEach((listener) => listener(state));
}

function setPhoneConnected(value) {
    if (typeof value !== 'boolean') {
        return;
    }
    phoneOverride = value;
    notify();
}

function setAuxPlugged(value) {
    if (typeof value !== 'boolean') {
        return;
    }
    auxPlugged = value;
    notify();
}

function isLevel(value, max) {
    return Number.isInteger(value) && value >= 0 && value <= max;
}

function setPhoneSignal(value) {
    if (!isLevel(value, SIGNAL_MAX)) {
        return;
    }
    phoneSignal = value;
    notify();
}

function setPhoneBattery(value) {
    if (!isLevel(value, BATTERY_MAX)) {
        return;
    }
    phoneBattery = value;
    notify();
}

function setPhoneCharging(value) {
    if (typeof value !== 'boolean') {
        return;
    }
    phoneCharging = value;
    notify();
}

function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

module.exports = {
    getState: getState,
    setPhoneConnected: setPhoneConnected,
    setAuxPlugged: setAuxPlugged,
    setPhoneSignal: setPhoneSignal,
    setPhoneBattery: setPhoneBattery,
    setPhoneCharging: setPhoneCharging,
    onChange: onChange,
    // Back to the start state (tests).
    reset: () => {
        phoneOverride = null;
        auxPlugged = false;
        phoneSignal = START_SIGNAL;
        phoneBattery = START_BATTERY;
        phoneCharging = false;
    }
};
