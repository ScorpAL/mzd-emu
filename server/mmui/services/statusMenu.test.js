const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const statusMenu = require('./statusMenu');
const mediaInputs = require('./mediaInputs');
const settings = require('./settings');
const usbPorts = require('./usbPorts');
const { assertSendMatches } = require('../../testing/guiContract');
const { createMockWs, msgIds, payloadOf } = require('../../testing/mockWs');
const { useCleanState } = require('../../testing/state');

// appName -> appStatus of every StatusMenu message, in the order sent.
function statuses(ws) {
    return ws.messages
        .filter((m) => m.msgId === 'StatusMenu')
        .map((m) => [m.params.payload.statusMenu.appName, m.params.payload.statusMenu.appStatus]);
}

const bluetoothMessages = (ws) => ws.messages.filter((m) => m.msgId === 'StatusMenuBTAudio');

describe('statusMenu', () => {
    useCleanState();
    beforeEach(() => {
        settings.currentSettings.bluetooth = 'On';
        mediaInputs.setPhoneConnected(true);
    });

    describe('which items are available', () => {
        // appName, implemented?, AUX plugged, phone connected, available?
        const rows = [
            ['fmradio', false, false, true, false],
            ['fmradio', true, false, true, true],
            ['amradio', false, false, true, false],
            ['amradio', true, false, true, true],
            ['auxin', false, true, true, false],
            ['auxin', true, false, true, false],
            ['auxin', true, true, true, true],
            ['btaudio', false, false, true, true],
            ['btaudio', false, false, false, true],
            ['cd', true, true, true, false],
            ['usba', false, true, true, false],
            ['usba', true, true, true, false],
            ['usbb', true, true, true, false],
            ['tv', true, true, true, false],
            ['dab', true, true, true, false],
            ['satradio', true, true, true, false],
            ['nothing', true, true, true, false],
            ['constructor', true, true, true, false]
        ];
        for (const [appName, implemented, aux, phone, expected] of rows) {
            it(`${appName}: application ${implemented ? 'exists' : 'missing'}, AUX ${aux}, phone ${phone} -> ${expected}`, () => {
                Object.keys(statusMenu.implemented).forEach((name) => {
                    statusMenu.implemented[name] = implemented;
                });
                mediaInputs.setAuxPlugged(aux);
                mediaInputs.setPhoneConnected(phone);
                assert.equal(statusMenu.isAvailable(appName), expected);
            });
        }
    });

    describe('the USB items', () => {
        const usbMessages = (ws) =>
            ws.messages
                .filter((m) => m.msgId === 'StatusMenuUSBAudio')
                .map((m) => m.params.payload.statusMenuUSBAudio);

        it('are Available only while a stick sits in the socket and the application exists', () => {
            for (const [implemented, plugged, expected] of [
                [false, true, false],
                [true, false, false],
                [true, true, true]
            ]) {
                statusMenu.implemented.usbaudio = implemented;
                usbPorts.setPlugged('A', plugged);
                assert.equal(statusMenu.isAvailable('usba'), expected);
                assert.equal(statusMenu.isAvailable('usbb'), false);
            }
        });

        it('send their own message, not StatusMenu: the id, the status and the name of the device', () => {
            statusMenu.implemented.usbaudio = true;
            usbPorts.setPlugged('B', true);
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            assert.equal(
                statuses(ws).some(([appName]) => appName.startsWith('usb')),
                false
            );
            assert.deepEqual(usbMessages(ws), [
                { usbAB: 'USB_A', statusMenu: { appStatus: 'Unavailable' }, displayName: '' },
                {
                    usbAB: 'USB_B',
                    statusMenu: { appStatus: 'Available' },
                    displayName: 'STICK B'
                }
            ]);
            assertSendMatches(ws.messages);
        });

        it('follow the plug for every connection, and a pulled stick is sent as Unavailable', () => {
            statusMenu.implemented.usbaudio = true;
            const first = createMockWs();
            const second = createMockWs();
            statusMenu.sendAll(first);
            statusMenu.sendAll(second);
            first.messages.length = second.messages.length = 0;

            usbPorts.setPlugged('A', true);
            for (const ws of [first, second]) {
                assert.deepEqual(
                    usbMessages(ws).map((m) => [m.usbAB, m.displayName]),
                    [['USB_A', 'STICK A']]
                );
            }
            usbPorts.setPlugged('A', false);
            assert.deepEqual(usbMessages(first).at(-1), {
                usbAB: 'USB_A',
                statusMenu: { appStatus: 'Unavailable' },
                displayName: ''
            });
            assert.equal(usbMessages(first).length, 2);
        });

        it('are not changed by the other inputs', () => {
            statusMenu.implemented.usbaudio = true;
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            ws.messages.length = 0;
            mediaInputs.setAuxPlugged(true);
            assert.deepEqual(usbMessages(ws), []);
        });
    });

    describe('sendAll', () => {
        it('tells the GUI the whole table: FM and AM wait for their applications, BT audio is enabled', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            assert.deepEqual(statuses(ws), [
                ['fmradio', 'Unavailable'],
                ['amradio', 'Unavailable'],
                ['auxin', 'Unavailable'],
                ['btaudio', 'Available'],
                ['cd', 'Unavailable'],
                ['tv', 'Unavailable'],
                ['dab', 'Unavailable'],
                ['satradio', 'Unavailable']
            ]);
            assertSendMatches(ws.messages);
        });

        it('names the phone for the BT audio item while one is connected', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            assert.deepEqual(payloadOf(ws, 'StatusMenuBTAudio'), {
                appStatus: 'Available',
                deviceName: 'Mock Phone'
            });
        });

        it('sends no name and Unavailable without a phone, and still enables the item', () => {
            mediaInputs.setPhoneConnected(false);
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            assert.deepEqual(payloadOf(ws, 'StatusMenuBTAudio'), {
                appStatus: 'Unavailable',
                deviceName: ''
            });
            assert.ok(
                statuses(ws).some(([name, status]) => name === 'btaudio' && status === 'Available')
            );
        });

        it('sends the table again to a connection that asks again', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            statusMenu.sendAll(ws);
            assert.equal(statuses(ws).length, 16);
        });
    });

    describe('changes after the start', () => {
        it('the AUX plug changes the AUX item of every connection, and only that', () => {
            Object.assign(statusMenu.implemented, { auxin: true });
            const first = createMockWs();
            const second = createMockWs();
            statusMenu.sendAll(first);
            statusMenu.sendAll(second);
            first.messages.length = second.messages.length = 0;

            mediaInputs.setAuxPlugged(true);
            for (const ws of [first, second]) {
                assert.deepEqual(statuses(ws), [['auxin', 'Available']]);
                assert.deepEqual(bluetoothMessages(ws), []);
            }
            mediaInputs.setAuxPlugged(true);
            assert.equal(statuses(first).length, 1, 'nothing changed, nothing sent');
        });

        it('the phone changes only the BT audio device', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            ws.messages.length = 0;

            mediaInputs.setPhoneConnected(false);
            assert.deepEqual(msgIds(ws), ['StatusMenuBTAudio']);
            assert.deepEqual(payloadOf(ws, 'StatusMenuBTAudio'), {
                appStatus: 'Unavailable',
                deviceName: ''
            });
            assertSendMatches(ws.messages);
        });

        it('refresh() follows the Bluetooth setting', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            ws.messages.length = 0;

            settings.currentSettings.bluetooth = 'Off';
            statusMenu.refresh();
            assert.equal(payloadOf(ws, 'StatusMenuBTAudio').appStatus, 'Unavailable');
        });

        it('a connection that closed is not written to again', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            ws.messages.length = 0;
            ws.close();
            mediaInputs.setPhoneConnected(false);
            assert.deepEqual(ws.messages, []);
        });
    });
});
