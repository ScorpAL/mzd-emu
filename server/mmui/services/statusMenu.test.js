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
            ['btaudio', false, false, false, false],
            ['aharadio', false, false, true, true],
            ['aharadio', false, false, false, false],
            ['stitcher', false, false, true, true],
            ['stitcher', false, false, false, false],
            // Pandora is not for the test car's destination (Europe), phone or not
            ['pandora', true, false, true, false],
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
        it('tells the GUI the whole table: FM and AM wait for their applications, the four phone items start enabled', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            assert.deepEqual(statuses(ws), [
                ['fmradio', 'Unavailable'],
                ['amradio', 'Unavailable'],
                ['auxin', 'Unavailable'],
                ['cd', 'Unavailable'],
                ['tv', 'Unavailable'],
                ['dab', 'Unavailable'],
                ['satradio', 'Unavailable'],
                // UIA_SYSTEM_Application_initializeMenus: Available for the BT audio apps, whatever the phone
                ['aharadio', 'Available'],
                ['btaudio', 'Available'],
                ['pandora', 'Available'],
                ['stitcher', 'Available']
            ]);
            assertSendMatches(ws.messages);
        });

        it('the libraries then show Aha and hide Pandora for the test car (Europe)', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            const visible = ws.messages
                .filter((m) => m.msgId === 'StatusMenuVisible')
                .map((m) => m.params.payload);
            assert.deepEqual(visible, [
                { appName: 'aharadio', state: 'Visible' },
                { appName: 'pandora', state: 'Hidden' }
            ]);
            assertSendMatches(ws.messages);
        });

        it('a phone at the start enables the phone items, and the table then says it again for them', () => {
            statusMenu.reset();
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            const lines = statuses(ws).filter(([name]) =>
                ['aharadio', 'btaudio', 'stitcher'].includes(name)
            );
            // the table (Available) and the libraries' own report (stored value 0 -> 1, Available)
            assert.equal(lines.length, 6);
            assert.ok(lines.every(([, status]) => status === 'Available'));
        });

        it('without a phone the table enables them and nothing greys them: the stored status is 0 and stays 0', () => {
            mediaInputs.setPhoneConnected(false);
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            const lines = statuses(ws).filter(([name]) =>
                ['aharadio', 'btaudio', 'pandora', 'stitcher'].includes(name)
            );
            assert.deepEqual(
                lines.map(([, status]) => status),
                ['Available', 'Available', 'Available', 'Available']
            );
            assert.equal(statusMenu.isAvailable('btaudio'), false);
            assert.equal(statusMenu.isAvailable('stitcher'), false);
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
            assert.equal(statuses(ws).length, 22, 'the second table is the whole table again');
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

        it('tells the listeners which phone item changed, once per change', () => {
            const changes = [];
            statusMenu.onConnectedAppChange((appName, available) =>
                changes.push([appName, available])
            );
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            changes.length = 0;
            mediaInputs.setPhoneConnected(false);
            assert.deepEqual(changes, [
                ['aharadio', false],
                ['btaudio', false],
                ['stitcher', false]
            ]);
            changes.length = 0;
            statusMenu.refresh();
            assert.deepEqual(changes, [], 'nothing changed, nobody is told');
        });

        it('the phone changes the BT audio device and the phone items, and only them', () => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            ws.messages.length = 0;

            mediaInputs.setPhoneConnected(false);
            assert.deepEqual(msgIds(ws), [
                'StatusMenuBTAudio',
                'StatusMenu',
                'StatusMenu',
                'StatusMenu'
            ]);
            assert.deepEqual(statuses(ws), [
                ['aharadio', 'Unavailable'],
                ['btaudio', 'Unavailable'],
                ['stitcher', 'Unavailable']
            ]);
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
