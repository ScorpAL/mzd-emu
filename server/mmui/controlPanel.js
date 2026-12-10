const WebSocketServer = require('ws').Server;
const logger = require('../logger');
const temperatureService = require('./services/temperatureService');
const mediaInputs = require('./services/mediaInputs');

// WebSocket endpoint for the emulator's own controls (the panel next to the GUI in the browser).
// It is deliberately separate from the guiifm socket: the GUI from jci/ must only see what the
// head unit would send, while these controls only exist in the emulator.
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
        ws.on('close', () => {
            unsubscribe();
            unsubscribeInputs();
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
            }
        });
    });

    return server;
}

module.exports = { createControlServer: createControlServer };
