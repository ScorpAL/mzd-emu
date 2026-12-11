const WebSocketServer = require('ws').Server;
const logger = require('../logger');
const temperatureService = require('./services/temperatureService');
const mediaInputs = require('./services/mediaInputs');
const discDrive = require('./services/discDrive');
const usbPorts = require('./services/usbPorts');
const ahaService = require('./services/ahaService');

// WebSocket endpoint for the emulator's own controls (the panel next to the GUI in the browser).
// It is deliberately separate from the guiifm socket: the GUI from jci/ must only see what the
// head unit would send, while these controls only exist in the emulator.
// What the panel shows of the CD drive: the disc the user wants and the state of the unit. The
// track and the time are not sent (the GUI shows them).
function discDriveMessage() {
    const state = discDrive.getState();
    return {
        type: 'discDrive',
        state: {
            fitted: state.fitted,
            choices: ['none', 'audioCd', 'dataCd'],
            disc: state.disc,
            target: state.target,
            ready: state.ready,
            operationStatus: state.operationStatus,
            operationError: state.operationError,
            discType: state.discType
        }
    };
}

// What the panel shows of the USB sockets: whether the stick of each socket is plugged in and what the
// player does. The track and the time are not sent (the GUI shows them).
function usbSocketsMessage() {
    const state = usbPorts.getState();
    return {
        type: 'usbSockets',
        state: {
            sockets: Object.fromEntries(
                Object.entries(state.sockets).map(([socket, entry]) => [
                    socket,
                    { plugged: entry.plugged, deviceName: entry.deviceName }
                ])
            ),
            selected: state.selected,
            playing: state.playing
        }
    };
}

function createControlServer(port) {
    const server = new WebSocketServer({ port: port });

    server.on('connection', (ws) => {
        const send = (state) => ws.send(JSON.stringify({ type: 'temperature', state: state }));
        send(temperatureService.getState());
        const unsubscribe = temperatureService.onChange(send);
        // The two fake inputs of the entertainment sources (the phone link, the AUX plug).
        const sendInputs = (state) =>
            ws.send(JSON.stringify({ type: 'mediaInputs', state: state }));
        sendInputs(mediaInputs.getState());
        const unsubscribeInputs = mediaInputs.onChange(sendInputs);
        // The CD drive: the disc wanted and what the unit does about it.
        const sendDrive = () => ws.send(JSON.stringify(discDriveMessage()));
        sendDrive();
        const unsubscribeDrive = discDrive.onChange((event) => {
            if (event.type === 'status' || event.type === 'wish') {
                sendDrive();
            }
        });
        // The USB sockets: the stick in each and which one plays.
        const sendUsb = () => ws.send(JSON.stringify(usbSocketsMessage()));
        sendUsb();
        const unsubscribeUsb = usbPorts.onChange((event) => {
            if (['plug', 'source', 'state', 'end'].includes(event.type)) {
                sendUsb();
            }
        });
        // What the Aha application on the phone answers (the one state the panel keeps for the phone apps).
        const sendAha = (state) => ws.send(JSON.stringify({ type: 'ahaService', state: state }));
        sendAha(ahaService.getState());
        const unsubscribeAha = ahaService.onChange(sendAha);
        ws.on('close', () => {
            unsubscribeAha();
            unsubscribe();
            unsubscribeInputs();
            unsubscribeDrive();
            unsubscribeUsb();
        });
        ws.on('error', (error) => logger.error('control', 'WebSocket error: %s', error.message));
        ws.on('message', (raw) => {
            let data;
            try {
                data = JSON.parse(raw.toString());
            } catch {
                return;
            }
            if (data && data.type === 'setTemperature') {
                temperatureService.setTemperature(data.value);
            } else if (data && data.type === 'setPhoneConnected') {
                mediaInputs.setPhoneConnected(data.value);
            } else if (data && data.type === 'setPhoneSignal') {
                mediaInputs.setPhoneSignal(data.value);
            } else if (data && data.type === 'setPhoneCharging') {
                mediaInputs.setPhoneCharging(data.value);
            } else if (data && data.type === 'setPhoneBattery') {
                mediaInputs.setPhoneBattery(data.value);
            } else if (data && data.type === 'setAuxPlugged') {
                mediaInputs.setAuxPlugged(data.value);
            } else if (data && data.type === 'setAhaService') {
                // A state the service does not know changes nothing.
                ahaService.setState(data.value);
            } else if (data && data.type === 'setDisc') {
                // A value the drive does not know, or a vehicle without the unit, changes nothing.
                discDrive.setDisc(data.value);
                sendDrive();
            } else if (data && data.type === 'setUsbPlugged') {
                // A socket that does not exist, or a value that is not a boolean, changes nothing.
                if (usbPorts.SOCKETS.includes(data.socket) && typeof data.value === 'boolean') {
                    usbPorts.setPlugged(data.socket, data.value);
                }
                sendUsb();
            }
        });
    });

    return server;
}

module.exports = { createControlServer: createControlServer };
