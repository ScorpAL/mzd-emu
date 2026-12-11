const logger = require('../../logger');
const phoneLink = require('./phoneLink');
const mediaInputs = require('./mediaInputs');
const tuner = require('./tuner');
const discDrive = require('./discDrive');
const usbPorts = require('./usbPorts');

// Availability of the Entertainment sources, as the GUI's Entertainment list shows it. The firmware
// has one source for it: UIA_SYSTEM_OnStatusMenuUpdate(appName, appId, appStatus, disconnectReason)
// becomes the message StatusMenu, and UIA_SYSTEM_OnStatusMenuUpdateBTAudio(appStatus, deviceName)
// becomes StatusMenuBTAudio (owner's logs, see docs/NATIVE_MAP.md). The GUI reads only the appName
// and the appStatus (jci/gui/apps/system/js/systemApp.js, _StatusMenuMsgHandler); the disconnect
// reason is not on the wire. Only the CD sends StatusMenuVisible from here (libjciuiacd.so,
// UIA_CD_GetAvailabilityCb: Visible once the disc unit says it is configured); the items that this car
// does not have stay hidden by the GUI default.
//
// The two USB items have a message of their own, StatusMenuUSBAudio (the firmware injects it from the USB
// audio library at the connect and the disconnect of a device, 23b section 2.4): the item is Available
// while a stick sits in its socket and carries the device's name. The sources are called usba and usbb
// (the firmware's own names, see audioSourceManager.js); the GUI items are USB_A and USB_B.
//
// The other items of the Applications and Communication lists are still sent by systemApp.js.

// An application that does not exist in the emulator cannot be opened, so its item stays
// Unavailable whatever the inputs say. The step that adds an application sets its flag (EC 36).
const implemented = {
    fmradio: false,
    amradio: false,
    auxin: false,
    cd: false,
    usbaudio: false
};

// source -> socket of the USB items, and the id that the GUI gives the socket in StatusMenuUSBAudio.
const USB_SOCKETS = { usba: 'A', usbb: 'B' };
const USB_GUI_IDS = { A: 'USB_A', B: 'USB_B' };

// appName -> is the item available. Evidence per row:
//   fmradio, amradio: available once the tuner is ready (TAU status 2); the emulator's tuner is
//     ready at start when it knows the region (services/tuner.js; emulator choice, EC 4).
//   auxin: available while something is plugged in (the owner's logs: onAuxStatus = 0 when not).
//   btaudio: the GUI item is enabled by default and the StatusMenu message enables it at start-up
//     (systemApp.js, _StatusMenuBTAudioMsgHandler: that message does not change availability).
//     Without a phone the click opens the system window "No Device Connected"
//     (systemApp.js, SelectBTAudio), so the item is always available (emulator choice, EC 31).
//   cd: available while the disc unit is ready, reports no error and is in one of the states that the
//     firmware calls available (a disc in Standby, Playing and so on; a drive with no disc or a disc that
//     loads is not: services/discDrive.js, libjciuiacd.so UIA_CD_PlayStatusCb). The owner's car shows it
//     Available at every start (logs: cd appStatus 1); the appStatus 0 lines are the boot and the shutdown.
//   tv, dab, satradio: not fitted to this car (logs: appStatus 0).
const availability = {
    fmradio: () => implemented.fmradio && tuner.isReady(),
    amradio: () => implemented.amradio && tuner.isReady(),
    auxin: () => implemented.auxin && mediaInputs.getState().auxPlugged,
    btaudio: () => true,
    cd: () => implemented.cd && discDrive.isAvailable(),
    tv: () => false,
    dab: () => false,
    satradio: () => false
};

// Every GUI connection that got the table, with what it was told last: { appName: status, btDevice }.
const clients = new Map();

function isAvailable(appName) {
    if (Object.hasOwn(USB_SOCKETS, appName)) {
        return implemented.usbaudio && usbPorts.isPlugged(USB_SOCKETS[appName]);
    }
    return Object.hasOwn(availability, appName) && availability[appName]();
}

// The payload of StatusMenuBTAudio: the phone's name while one is connected.
function btAudioPayload() {
    const connected = phoneLink.isConnected();
    return {
        appStatus: connected ? 'Available' : 'Unavailable',
        deviceName: connected ? phoneLink.deviceName() : ''
    };
}

// The payload of StatusMenuUSBAudio of one socket: the device's name while a stick is plugged in.
function usbAudioPayload(socket) {
    const available = implemented.usbaudio && usbPorts.isPlugged(socket);
    return {
        statusMenuUSBAudio: {
            usbAB: USB_GUI_IDS[socket],
            statusMenu: { appStatus: available ? 'Available' : 'Unavailable' },
            displayName: available ? usbPorts.deviceOf(socket).name : ''
        }
    };
}

function sendMsg(ws, msgId, payload) {
    ws.send(JSON.stringify({ msgType: 'msg', uiaId: 'system', msgId: msgId, params: { payload } }));
    logger.debug('statusmenu', 'Sent message msgId=%s', msgId);
}

// Sends what differs from `sent` (everything when it is empty) and remembers it.
// The CD item is shown once the disc unit is configured (StatusMenuVisible Visible) and the CD
// application exists. The firmware sends nothing for a unit that is not connected (EC 53).
function cdVisible() {
    return implemented.cd && discDrive.isFitted();
}

function sendChanges(ws, sent) {
    if (cdVisible() && !sent.cdVisible) {
        sent.cdVisible = true;
        sendMsg(ws, 'StatusMenuVisible', { appName: 'cd', state: 'Visible' });
    }
    for (const appName of Object.keys(availability)) {
        const appStatus = isAvailable(appName) ? 'Available' : 'Unavailable';
        if (sent[appName] !== appStatus) {
            sent[appName] = appStatus;
            sendMsg(ws, 'StatusMenu', { statusMenu: { appName, appStatus } });
        }
    }
    const bluetooth = btAudioPayload();
    const key = `${bluetooth.appStatus}/${bluetooth.deviceName}`;
    if (sent.btaudioDevice !== key) {
        sent.btaudioDevice = key;
        sendMsg(ws, 'StatusMenuBTAudio', bluetooth);
    }
    for (const socket of usbPorts.SOCKETS) {
        const payload = usbAudioPayload(socket);
        const usbKey = `${payload.statusMenuUSBAudio.statusMenu.appStatus}/${payload.statusMenuUSBAudio.displayName}`;
        if (sent[`usb${socket}`] !== usbKey) {
            sent[`usb${socket}`] = usbKey;
            sendMsg(ws, 'StatusMenuUSBAudio', payload);
        }
    }
}

// What an application wants to tell a new GUI connection right after the table (a Set, so that
// registering the same function twice is one listener).
const connectionListeners = new Set();

// Start-up of a GUI connection: the whole table. The connection is then kept up to date.
function sendAll(ws) {
    clients.set(ws, {});
    sendChanges(ws, clients.get(ws));
    connectionListeners.forEach((listener) => listener(ws));
    if (typeof ws.once === 'function') {
        ws.once('close', () => clients.delete(ws));
    }
}

// Something an item depends on changed (a plug, the phone, the Bluetooth setting): tell every
// connection what changed.
function refresh() {
    clients.forEach((sent, ws) => sendChanges(ws, sent));
}

mediaInputs.onChange(refresh);
discDrive.onChange((event) => {
    if (event.type === 'status') {
        refresh();
    }
});
usbPorts.onChange((event) => {
    if (event.type === 'plug') {
        refresh();
    }
});

module.exports = {
    implemented: implemented,
    isAvailable: isAvailable,
    USB_SOCKETS: USB_SOCKETS,
    sendAll: sendAll,
    refresh: refresh,
    // The GUI connections that got the table: every one is a screen that shows the application messages.
    onNewConnection: (listener) => connectionListeners.add(listener),
    connections: () => [...clients.keys()],
    // Forgets every connection (tests).
    reset: () => clients.clear()
};
