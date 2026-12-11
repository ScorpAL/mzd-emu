const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const aharadioApp = require('./aharadioApp');
const dispatcher = require('../dispatcher');
const settings = require('../services/settings');
const mediaInputs = require('../services/mediaInputs');
const ahaService = require('../services/ahaService');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const { withProfile } = require('../../testing/vehicle');
const {
    createMockWs,
    contexts,
    contextPaths,
    messageOf,
    payloadOf
} = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStackPaths } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');
const { assertSendMatches } = require('../../testing/guiContract');

// Sends GUI events through the dispatcher, as [uiaId, eventId] pairs.
function send(ws, ...events) {
    events.forEach(([uiaId, eventId]) => dispatcher(ws, uiaId, eventId, {}));
}

const OPEN = ['system', 'SelectAhaRadio'];
const OK = ['common', 'Global.Yes'];

function setPhone(bluetooth, link) {
    settings.currentSettings.bluetooth = bluetooth;
    withProfile({ signals: { phone: { bluetoothConnected: link === 'On' } } });
}

// A GUI connection that the status menu knows (it is told when the phone's audio goes away).
function connect(t) {
    const ws = createMockWs();
    statusMenu.sendAll(ws);
    t.after(() => ws.close());
    return ws;
}

describe('aharadioApp (the partly emulated Aha Radio application)', () => {
    useCleanState();
    beforeEach(() => {
        setPhone('On', 'On');
        aharadioApp.register();
        aharadioApp.config.connectTimeoutMs = 2500;
    });

    describe('with a phone', () => {
        it('the Entertainment item opens the SplashScreen and makes Aha the audio source', () => {
            setBackStack(['system', 'HomeScreen'], ['system', 'Entertainment']);
            const ws = createMockWs();
            send(ws, OPEN);
            aharadioApp.cancelConnect(ws);
            assert.deepEqual(contextPaths(ws), ['aharadio/SplashScreen']);
            assert.deepEqual(payloadOf(ws, 'StatusUpdateAudioSource'), {
                statusAudio: { audioSource: 'AhaRadio', audioActive: 'Play' }
            });
            assert.equal(audioSourceManager.slots().active, 'aharadio');
            // The Entertainment list stays below the Aha screens; they are no back stack entries.
            assert.deepEqual(backStackPaths(), ['system/HomeScreen', 'system/Entertainment']);
        });

        it('the error dialog comes after the timeout, with the reason of the panel input', (t) => {
            const timers = useMockTimers(t);
            const ws = createMockWs();
            send(ws, OPEN);
            timers.tick(2499);
            assert.deepEqual(contexts(ws), ['SplashScreen']);
            timers.tick(1);
            assert.deepEqual(contexts(ws), ['SplashScreen', 'ErrorCondition']);
            const error = ws.messages.find((m) => m.ctxtId === 'ErrorCondition');
            assert.deepEqual(error.params.payload, { errorReason: 'AhaNotFound' });
            assert.equal(aharadioApp.dialogs.ahaErrorActive, true);
        });

        for (const [state, reason] of [
            ['notInstalled', 'AhaNotFound'],
            ['notLoggedIn', 'MobileDeviceError'],
            ['mobileDeviceError', 'MobileDeviceError'],
            ['noNetwork', 'NoNetworkAvailable'],
            ['maintenance', 'AhaMaintenance']
        ]) {
            it(`the panel state ${state} gives the reason ${reason}`, () => {
                aharadioApp.config.connectTimeoutMs = 0;
                ahaService.setState(state);
                const ws = createMockWs();
                send(ws, OPEN);
                const error = ws.messages.find((m) => m.ctxtId === 'ErrorCondition');
                assert.equal(error.params.payload.errorReason, reason);
            });
        }

        it('the source before Aha takes over in the background and the dialog stays', () => {
            aharadioApp.config.connectTimeoutMs = 0;
            statusMenu.implemented.amradio = true;
            audioSourceManager.register('amradio', {
                sendState: () => {},
                open: () => {}
            });
            settings.currentSettings.lastAudioSources = ['amradio', 'fmradio', 'amradio'];
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            send(ws, OPEN);
            assert.equal(audioSourceManager.slots().active, 'amradio');
            assert.deepEqual(contexts(ws).slice(-2), ['SplashScreen', 'ErrorCondition']);
            ws.close();
        });

        it('OK on the dialog (Global.Yes) returns to the Entertainment list without growing the back stack', () => {
            aharadioApp.config.connectTimeoutMs = 0;
            setBackStack(['system', 'HomeScreen'], ['system', 'Entertainment']);
            const ws = createMockWs();
            send(ws, OPEN);
            ws.messages.length = 0;
            send(ws, OK);
            assert.deepEqual(contextPaths(ws), ['system/Entertainment']);
            assert.deepEqual(backStackPaths(), ['system/HomeScreen', 'system/Entertainment']);
            assert.equal(aharadioApp.dialogs.ahaErrorActive, false);
        });

        it('the Audio Sources button of the SplashScreen shows the Entertainment list; the attempt goes on', (t) => {
            const timers = useMockTimers(t);
            setBackStack(['system', 'Entertainment']);
            const ws = createMockWs();
            send(ws, OPEN);
            ws.messages.length = 0;
            send(ws, ['aharadio', 'SelectSource']);
            assert.deepEqual(contextPaths(ws), ['system/Entertainment']);

            // Without the focus the error is a status bar notification and Aha goes to Idle.
            ws.messages.length = 0;
            timers.tick(2500);
            assert.deepEqual(contextPaths(ws), ['aharadio/Idle']);
            const notification = messageOf(ws, 'TimedSbn_ErrorMobileDevice');
            assert.deepEqual(notification.params, {});
            assert.equal(notification.uiaId, 'aharadio');
            assert.equal(aharadioApp.dialogs.ahaErrorActive, false);
        });

        for (const [state, msgId] of [
            ['noNetwork', 'TimedSbn_ErrorNoNetworkConnection'],
            ['maintenance', 'TimedSbn_ErrorMaintenance'],
            ['notInstalled', 'TimedSbn_ErrorMobileDevice'],
            ['notLoggedIn', 'TimedSbn_ErrorMobileDevice']
        ]) {
            it(`without the focus the state ${state} sends ${msgId}`, (t) => {
                const timers = useMockTimers(t);
                ahaService.setState(state);
                const ws = createMockWs();
                send(ws, OPEN, ['aharadio', 'SelectSource']);
                timers.tick(2500);
                assert.ok(messageOf(ws, msgId));
            });
        }

        it('another source activated meanwhile ends the attempt', (t) => {
            const timers = useMockTimers(t);
            statusMenu.implemented.amradio = true;
            audioSourceManager.register('amradio', {
                sendState: () => {},
                open: (ws) =>
                    ws.send(
                        JSON.stringify({
                            msgType: 'ctxtChg',
                            uiaId: 'amradio',
                            ctxtId: 'NowPlaying'
                        })
                    )
            });
            const ws = createMockWs();
            send(ws, OPEN);
            audioSourceManager.activate(ws, 'amradio');
            ws.messages.length = 0;
            timers.tick(5000);
            assert.deepEqual(ws.messages, []);
        });
    });

    describe('when the phone audio goes away', () => {
        it('with the focus: ErrorCondition without a reason (the GUI shows its default text)', (t) => {
            const ws = connect(t);
            send(ws, OPEN);
            ws.messages.length = 0;
            mediaInputs.setPhoneConnected(false);
            statusMenu.refresh();
            assert.deepEqual(contextPaths(ws), ['aharadio/ErrorCondition']);
            const error = ws.messages.find((m) => m.ctxtId === 'ErrorCondition');
            assert.equal(error.params, undefined);
            assert.equal(aharadioApp.dialogs.ahaErrorActive, true);
        });

        it('without the focus: Idle', (t) => {
            const ws = connect(t);
            send(ws, OPEN, ['aharadio', 'SelectSource']);
            ws.messages.length = 0;
            mediaInputs.setPhoneConnected(false);
            statusMenu.refresh();
            assert.deepEqual(contextPaths(ws), ['aharadio/Idle']);
        });

        it('nothing happens when Aha was never opened', (t) => {
            const ws = connect(t);
            ws.messages.length = 0;
            mediaInputs.setPhoneConnected(false);
            statusMenu.refresh();
            assert.deepEqual(contextPaths(ws), []);
        });
    });

    describe('the GUI contract', () => {
        it('every context and notification it sends is one the GUI has and reads', (t) => {
            const timers = useMockTimers(t);
            for (const state of Object.keys(ahaService.STATES)) {
                ahaService.setState(state);
                const dialog = createMockWs();
                send(dialog, OPEN);
                timers.tick(2500);
                send(dialog, OK);
                const away = createMockWs();
                send(away, OPEN, ['aharadio', 'SelectSource']);
                timers.tick(2500);
                for (const ws of [dialog, away]) {
                    assertSendMatches(ws.messages);
                }
            }
            const lost = connect(t);
            send(lost, OPEN);
            mediaInputs.setPhoneConnected(false);
            statusMenu.refresh();
            assertSendMatches(lost.messages);
        });
    });

    describe('where the system decides before the application', () => {
        it('without a phone the No Device window opens and Aha does not start', () => {
            for (const [bluetooth, link] of [
                ['Off', 'On'],
                ['On', 'Off']
            ]) {
                setPhone(bluetooth, link);
                const ws = createMockWs();
                send(ws, OPEN);
                assert.deepEqual(contextPaths(ws), ['system/NoDevice']);
                assert.equal(audioSourceManager.slots().active, 'fmradio');
            }
        });

        it('for a vehicle without Aha (Canada with J03G) the alert System_NoAhaRadio_Alert', () => {
            withProfile({
                car: { destination: 'CA', model: 'J03G' },
                signals: { phone: { bluetoothConnected: true } }
            });
            const ws = createMockWs();
            send(ws, OPEN);
            assert.deepEqual(contextPaths(ws), []);
            const alert = ws.messages.find((m) => m.msgType === 'alert');
            assert.equal(alert.alertId, 'System_NoAhaRadio_Alert');
        });
    });
});
