const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const audioSourceManager = require('./audioSourceManager');
const statusMenu = require('./statusMenu');
const mediaInputs = require('./mediaInputs');
const usbPorts = require('./usbPorts');
const settings = require('./settings');
const protocol = require('../protocol');
const dispatcher = require('../dispatcher');
const { assertSendMatches } = require('../../testing/guiContract');
const { captureLogs } = require('../../testing/logs');
const { createMockWs, contextPaths, msgIds, payloadOf } = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStackPaths } = require('../../testing/state');

// A stand-in for a source application: it sends one message of its own, then opens NowPlaying.
function registerApp(source) {
    audioSourceManager.register(source, {
        sendState: (ws) =>
            ws.send(JSON.stringify({ msgType: 'msg', uiaId: source, msgId: 'State', params: {} })),
        open: (ws) => protocol.sendContextChange(ws, source, 'NowPlaying')
    });
}

const saved = () => settings.currentSettings.lastAudioSources;

describe('audioSourceManager', () => {
    const fixture = useCleanState();

    describe('the slots', () => {
        it('start as the firmware default: FM in all three', () => {
            assert.deepEqual(audioSourceManager.slots(), {
                active: 'fmradio',
                previous: 'fmradio',
                broadcast: 'fmradio'
            });
        });

        it('are read from the user settings', () => {
            settings.currentSettings.lastAudioSources = ['btaudio', 'amradio', 'amradio'];
            assert.deepEqual(audioSourceManager.slots(), {
                active: 'btaudio',
                previous: 'amradio',
                broadcast: 'amradio'
            });
        });

        it('read a value that is no source, or a damaged list, as FM', () => {
            settings.currentSettings.lastAudioSources = ['usbc', 'toString', 7];
            assert.deepEqual(audioSourceManager.slots(), {
                active: 'fmradio',
                previous: 'fmradio',
                broadcast: 'fmradio'
            });
            for (const damaged of [null, 'amradio', undefined, {}]) {
                settings.currentSettings.lastAudioSources = damaged;
                assert.equal(audioSourceManager.slots().active, 'fmradio');
            }
        });

        it('are part of what the settings file saves', () => {
            assert.deepEqual(settings.DEFAULT_SETTINGS.lastAudioSources, [
                'fmradio',
                'fmradio',
                'fmradio'
            ]);
        });
    });

    describe('activate', () => {
        beforeEach(() => {
            statusMenu.implemented.fmradio = true;
            statusMenu.implemented.amradio = true;
            statusMenu.implemented.auxin = true;
            for (const source of ['fmradio', 'amradio', 'auxin']) {
                registerApp(source);
            }
        });

        // Slots after activating the sources in turn, starting from the default.
        const updates = [
            {
                name: 'AM after FM',
                steps: ['amradio'],
                expected: ['amradio', 'fmradio', 'amradio']
            },
            {
                name: 'AUX after AM',
                steps: ['amradio', 'auxin'],
                expected: ['auxin', 'amradio', 'amradio']
            },
            {
                name: 'FM after AUX after AM',
                steps: ['amradio', 'auxin', 'fmradio'],
                expected: ['fmradio', 'auxin', 'fmradio']
            },
            {
                name: 'the same source twice keeps "previous"',
                steps: ['amradio', 'amradio'],
                expected: ['amradio', 'fmradio', 'amradio']
            }
        ];
        for (const { name, steps, expected } of updates) {
            it(`updates the slots: ${name}, and saves each change`, () => {
                mediaInputs.setAuxPlugged(true);
                const ws = createMockWs();
                for (const source of steps) {
                    assert.equal(audioSourceManager.activate(ws, source), true);
                }
                assert.deepEqual(saved(), expected);
                assert.equal(fixture.saves, steps.length);
            });
        }

        it('sends the application state, the playing mark, then NowPlaying, on an empty back stack', () => {
            setBackStack(['system', 'Entertainment'], ['system', 'Applications']);
            const ws = createMockWs();
            assert.equal(audioSourceManager.activate(ws, 'amradio'), true);

            const order = ws.messages
                .filter((m) => m.msgType === 'msg' || m.msgType === 'ctxtChg')
                .map((m) => `${m.msgType}:${m.msgId ?? m.ctxtId}`);
            assert.deepEqual(order, [
                'ctxtChg:Idle',
                'msg:State',
                'msg:StatusUpdateAudioSource',
                'ctxtChg:NowPlaying'
            ]);
            assert.deepEqual(payloadOf(ws, 'StatusUpdateAudioSource'), {
                statusAudio: { audioSource: 'AMRadio', audioActive: 'Play' }
            });
            // The stand-in State message of registerApp is not a message of the GUI.
            assertSendMatches(ws.messages.filter((m) => m.msgId !== 'State'));
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying']);
        });

        it('parks the source that played before in Idle, and nobody on the first start', () => {
            const ws = createMockWs();
            audioSourceManager.activate(ws, 'fmradio');
            assert.deepEqual(contextPaths(ws), ['fmradio/NowPlaying']);

            audioSourceManager.activate(ws, 'amradio');
            assert.deepEqual(contextPaths(ws).slice(1), ['fmradio/Idle', 'amradio/NowPlaying']);
        });

        it('says "source not available" and changes nothing when the item is unavailable', () => {
            const ws = createMockWs();
            assert.equal(audioSourceManager.activate(ws, 'auxin'), false);
            assert.deepEqual(msgIds(ws), ['TimedSBN_SourceNotAvailable']);
            assert.deepEqual(payloadOf(ws, 'TimedSBN_SourceNotAvailable'), {
                audioSource: 'AuxIn'
            });
            assertSendMatches(ws.messages);
            assert.deepEqual(contextPaths(ws), []);
            assert.deepEqual(saved(), ['fmradio', 'fmradio', 'fmradio']);
            assert.equal(fixture.saves, 0);
        });

        it('does nothing for a source whose application does not exist yet, and logs it', (t) => {
            const logs = captureLogs(t, 'info');
            audioSourceManager.reset();
            const ws = createMockWs();
            assert.equal(audioSourceManager.activate(ws, 'fmradio'), false);
            assert.deepEqual(ws.messages, []);
            assert.ok(logs.find({ level: 'info', message: /application not emulated yet/ }));
            assert.equal(fixture.saves, 0);
        });

        it('refuses a name that is no source', () => {
            const ws = createMockWs();
            for (const name of ['usbc', 'constructor', undefined]) {
                assert.equal(audioSourceManager.activate(ws, name), false);
            }
            assert.deepEqual(ws.messages, []);
        });
    });

    describe('resume', () => {
        beforeEach(() => {
            statusMenu.implemented.amradio = true;
            statusMenu.implemented.auxin = true;
            for (const source of ['amradio', 'auxin']) {
                registerApp(source);
            }
        });

        // Slots and what is usable -> the source resume opens.
        const cases = [
            { slots: ['auxin', 'amradio', 'amradio'], aux: true, expected: 'auxin' },
            { slots: ['auxin', 'amradio', 'fmradio'], aux: false, expected: 'amradio' },
            { slots: ['auxin', 'fmradio', 'amradio'], aux: false, expected: 'amradio' },
            { slots: ['auxin', 'fmradio', 'fmradio'], aux: false, expected: null },
            { slots: ['fmradio', 'fmradio', 'fmradio'], aux: true, expected: null }
        ];
        for (const { slots, aux, expected } of cases) {
            it(`${slots.join(', ')} with AUX ${aux ? 'plugged' : 'unplugged'} -> ${expected ?? 'the list'}`, () => {
                settings.currentSettings.lastAudioSources = slots;
                mediaInputs.setAuxPlugged(aux);
                const ws = createMockWs();
                assert.equal(audioSourceManager.resume(ws), expected !== null);
                if (expected) {
                    assert.deepEqual(contextPaths(ws).at(-1), `${expected}/NowPlaying`);
                } else {
                    assert.deepEqual(ws.messages, []);
                }
            });
        }

        it('a source without an application is not usable even when its item is available', () => {
            settings.currentSettings.lastAudioSources = ['btaudio', 'btaudio', 'btaudio'];
            settings.currentSettings.bluetooth = 'On';
            mediaInputs.setPhoneConnected(true);
            assert.equal(statusMenu.isAvailable('btaudio'), true);
            assert.equal(audioSourceManager.resume(createMockWs()), false);
        });
    });

    describe('the USB sources', () => {
        it('are the firmware names usba and usbb, and the GUI items USB_A and USB_B', () => {
            assert.ok(audioSourceManager.SOURCES.includes('usba'));
            assert.ok(audioSourceManager.SOURCES.includes('usbb'));
            const ws = createMockWs();
            audioSourceManager.sendStatus(ws, 'usba');
            audioSourceManager.sendStatus(ws, 'usbb');
            assert.deepEqual(
                ws.messages.map((m) => m.params.payload.statusAudio.audioSource),
                ['USB_A', 'USB_B']
            );
            assertSendMatches(ws.messages);
        });

        it('are remembered in the slots like any source', () => {
            statusMenu.implemented.usbaudio = true;
            usbPorts.setPlugged('A', true);
            registerApp('usba');
            audioSourceManager.activate(createMockWs(), 'usba');
            assert.deepEqual(saved(), ['usba', 'fmradio', 'fmradio']);
        });

        it('one application serves both: no Idle between them, and one Idle at boot', () => {
            statusMenu.implemented.usbaudio = true;
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('B', true);
            for (const source of ['usba', 'usbb']) {
                audioSourceManager.register(source, {
                    uiaId: 'usbaudio',
                    sendState: () => {},
                    open: (ws) => protocol.sendContextChange(ws, 'usbaudio', 'NowPlaying')
                });
            }
            audioSourceManager.activate(createMockWs(), 'usba');
            const ws = createMockWs();
            audioSourceManager.activate(ws, 'usbb');
            assert.deepEqual(contextPaths(ws), ['usbaudio/NowPlaying']);
            const boot = createMockWs();
            audioSourceManager.preloadIdle(boot);
            assert.deepEqual(contextPaths(boot), ['usbaudio/Idle']);
        });

        it('cannot be opened with an empty socket', () => {
            statusMenu.implemented.usbaudio = true;
            registerApp('usba');
            const ws = createMockWs();
            assert.equal(audioSourceManager.activate(ws, 'usba'), false);
            assert.deepEqual(payloadOf(ws, 'TimedSBN_SourceNotAvailable'), {
                audioSource: 'USB_A'
            });
        });
    });

    describe('the boot preload', () => {
        it('parks the applications the emulator has in Idle, and nothing else', () => {
            const ws = createMockWs();
            audioSourceManager.preloadIdle(ws);
            assert.deepEqual(contextPaths(ws), []);

            registerApp('auxin');
            const again = createMockWs();
            audioSourceManager.preloadIdle(again);
            assert.deepEqual(contextPaths(again), ['auxin/Idle']);
        });
    });

    describe('from the Entertainment list and Home', () => {
        it('SelectEntertainment opens the list while no source can be opened', () => {
            const ws = createMockWs();
            dispatcher(ws, 'system', 'SelectEntertainment', {});
            assert.deepEqual(contextPaths(ws), ['system/Entertainment']);
        });

        it('SelectEntertainment opens the last source when it can be opened', () => {
            statusMenu.implemented.amradio = true;
            registerApp('amradio');
            settings.currentSettings.lastAudioSources = ['amradio', 'fmradio', 'amradio'];
            const ws = createMockWs();
            dispatcher(ws, 'system', 'SelectEntertainment', {});
            assert.deepEqual(contextPaths(ws), ['amradio/NowPlaying']);
        });

        it('the FM and AM items activate their sources', () => {
            statusMenu.implemented.fmradio = true;
            registerApp('fmradio');
            const ws = createMockWs();
            dispatcher(ws, 'system', 'SelectRadioFM', {});
            assert.deepEqual(contextPaths(ws), ['fmradio/NowPlaying']);

            const other = createMockWs();
            dispatcher(other, 'system', 'SelectRadioAM', {});
            assert.deepEqual(msgIds(other), ['TimedSBN_SourceNotAvailable']);
            assert.deepEqual(payloadOf(other, 'TimedSBN_SourceNotAvailable'), {
                audioSource: 'AMRadio'
            });
        });
    });
    // The phone applications (analysis 29): they keep the Entertainment list under their screens, and when the
    // phone does not answer they say "cannot play", which gives the audio to the source before them.
    describe('a source that cannot play (Aha, Stitcher)', () => {
        beforeEach(() => {
            statusMenu.implemented.amradio = true;
            registerApp('amradio');
            mediaInputs.setPhoneConnected(true);
            settings.currentSettings.bluetooth = 'On';
            audioSourceManager.register('aharadio', {
                sendState: () => {},
                deactivate: () => {},
                open: (ws) => protocol.sendContextChange(ws, 'aharadio', 'SplashScreen')
            });
            settings.currentSettings.lastAudioSources = ['amradio', 'fmradio', 'amradio'];
        });

        it('are marked in the Entertainment list with the GUI ids AhaRadio and Stitcher', () => {
            const ws = createMockWs();
            audioSourceManager.activate(ws, 'aharadio', { keepStack: true });
            assert.deepEqual(payloadOf(ws, 'StatusUpdateAudioSource'), {
                statusAudio: { audioSource: 'AhaRadio', audioActive: 'Play' }
            });
            assert.equal(audioSourceManager.slots().active, 'aharadio');
        });

        it('keepStack leaves the back stack as it is, the others clear it', () => {
            setBackStack(['system', 'HomeScreen'], ['system', 'Entertainment']);
            audioSourceManager.activate(createMockWs(), 'aharadio', { keepStack: true });
            assert.deepEqual(backStackPaths(), ['system/HomeScreen', 'system/Entertainment']);
            audioSourceManager.activate(createMockWs(), 'amradio');
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying']);
        });

        it('the source before takes over in the background and the screen stays', (t) => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            t.after(() => ws.close());
            audioSourceManager.activate(ws, 'aharadio', { keepStack: true });
            ws.messages.length = 0;
            assert.equal(audioSourceManager.cannotPlay('aharadio'), true);
            // No context change at all: the application keeps its screen (its own dialog).
            assert.deepEqual(contextPaths(ws), []);
            assert.deepEqual(payloadOf(ws, 'StatusUpdateAudioSource'), {
                statusAudio: { audioSource: 'AMRadio', audioActive: 'Play' }
            });
            assert.equal(audioSourceManager.slots().active, 'amradio');
        });

        it('the failed source is dropped from the history: the last radio takes its place', (t) => {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            t.after(() => ws.close());
            audioSourceManager.activate(ws, 'aharadio', { keepStack: true });
            audioSourceManager.cannotPlay('aharadio');
            assert.deepEqual(saved(), ['amradio', 'amradio', 'amradio']);
        });

        it('changes nothing for a source that is not the active one', () => {
            assert.equal(audioSourceManager.cannotPlay('aharadio'), false);
            assert.deepEqual(saved(), ['amradio', 'fmradio', 'amradio']);
        });
    });

    // A source that stopped (17 section 4.10): the unit's own rule is decoded from
    // UIA_SYSTEM_AudioSourceManager_notifyAppStatusUpdated and activatePrevious.
    describe('sourceLost', () => {
        beforeEach(() => {
            statusMenu.implemented.fmradio = true;
            statusMenu.implemented.amradio = true;
            statusMenu.implemented.auxin = true;
            mediaInputs.setAuxPlugged(true);
            for (const source of ['fmradio', 'amradio', 'auxin']) {
                registerApp(source);
            }
            settings.currentSettings.lastAudioSources = ['auxin', 'amradio', 'fmradio'];
        });

        function connect(t, ...screens) {
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            setBackStack(...screens);
            ws.messages.length = 0;
            return ws;
        }

        it('User, with its screen shown: parks it, the source before takes over and shows its screen', (t) => {
            const ws = connect(t, ['system', 'HomeScreen'], ['auxin', 'AuxInActive']);
            audioSourceManager.sourceLost('auxin', { reason: 'User' });
            assert.deepEqual(contextPaths(ws).slice(0, 1), ['auxin/Idle']);
            assert.equal(audioSourceManager.slots().active, 'amradio');
            assert.deepEqual(contextPaths(ws).slice(-1), ['amradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying']);
        });

        it("User, with another screen shown: the source before takes over in the background and takes the lost screen's place", (t) => {
            const ws = connect(t, ['auxin', 'AuxInActive'], ['audiosettings', 'SoundTab']);
            audioSourceManager.sourceLost('auxin', { reason: 'User' });
            assert.equal(audioSourceManager.slots().active, 'amradio');
            assert.deepEqual(contextPaths(ws), ['auxin/Idle']);
            assert.deepEqual(backStackPaths(), ['amradio/NowPlaying', 'audiosettings/SoundTab']);
        });

        it('User, nothing to take over and the screen shown: the Entertainment list', (t) => {
            for (const source of ['fmradio', 'amradio']) {
                statusMenu.implemented[source] = false;
            }
            const ws = connect(t, ['auxin', 'AuxInActive']);
            audioSourceManager.sourceLost('auxin', { reason: 'User' });
            assert.deepEqual(contextPaths(ws), ['auxin/Idle', 'system/Entertainment']);
            assert.deepEqual(backStackPaths(), ['system/Entertainment']);
        });

        it('System, for a source with no wait: nothing takes over', (t) => {
            const ws = connect(t, ['auxin', 'AuxInActive']);
            audioSourceManager.sourceLost('auxin', { reason: 'System' });
            assert.deepEqual(contextPaths(ws), ['auxin/Idle']);
            assert.equal(audioSourceManager.slots().active, 'auxin');
            assert.equal(audioSourceManager.isReconnecting(), false);
        });

        it('the buttons of the dialogs do nothing when the dialog is not the screen on top', (t) => {
            const ws = connect(t, ['system', 'Entertainment']);
            assert.equal(audioSourceManager.leaveReconnectDialog(ws, 'SourceReconnect'), false);
            assert.deepEqual(contextPaths(ws), []);
        });
    });
});
