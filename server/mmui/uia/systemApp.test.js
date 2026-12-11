const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const systemApp = require('./systemApp');
const coldStart = require('../services/coldStart');
const { withProfile } = require('../../testing/vehicle');
const { createMockWs, contexts, contextPaths, msgIds } = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStack, backStackPaths } = require('../../testing/state');
const settings = require('../services/settings');
const { captureLogs } = require('../../testing/logs');
const { useMockTimers } = require('../../testing/timers');

const { events, dialogs } = systemApp;

describe('systemApp', () => {
    useCleanState();

    describe('cold start', () => {
        it('Global.InitGui clears navigation and sends no context of its own', () => {
            setBackStack(['system', 'Applications']);
            const ws = createMockWs();
            events['Global.InitGui'](ws);
            assert.deepEqual(backStack(), []);
            assert.deepEqual(ws.messages, []);
        });

        it('GetStartupSettings sends the state of every subsystem and lands on IntroAnimation', () => {
            const ws = createMockWs();
            systemApp.handleGetStartupSettings(ws);
            systemApp.cancelColdStart(ws);

            for (const msgId of ['Region', 'BoseAvailable', 'BTStatusAndList']) {
                assert.ok(
                    ws.messages.some((m) => m.msgId === msgId),
                    msgId
                );
            }
            assert.deepEqual(contextPaths(ws), ['stitcher/Idle', 'system/IntroAnimation']);
            // The startup context change does not itself become a back-stack entry.
            assert.deepEqual(backStack(), []);
        });

        it('GetStartupSettings sends the Entertainment availability before the Applications state', () => {
            const ws = createMockWs();
            systemApp.handleGetStartupSettings(ws);
            systemApp.cancelColdStart(ws);

            const ids = msgIds(ws);
            assert.ok(ids.indexOf('StatusMenuBTAudio') < ids.indexOf('StatusUpdateEcoEnergy'));
            const menu = ws.messages
                .filter((m) => m.msgId === 'StatusMenu')
                .map((m) => m.params.payload.statusMenu.appName);
            assert.ok(menu.indexOf('btaudio') < menu.indexOf('ecoenergy'), menu.join());
        });

        it('the startup reply waits for the simulated boot time', (t) => {
            const timers = useMockTimers(t);
            coldStart.config.bootDelayMs = 8000;
            const ws = createMockWs();

            systemApp.scheduleStartupSettings(ws);
            timers.tick(7999);
            assert.deepEqual(ws.messages, []);

            timers.tick(1);
            assert.ok(msgIds(ws).includes('Region'));
            assert.deepEqual(contexts(ws), ['Idle', 'IntroAnimation']);
            systemApp.cancelColdStart(ws);
        });

        it('IntroAnimation plays, and the Disclaimer opens only when the boot video ends', (t) => {
            const timers = useMockTimers(t);
            const ws = createMockWs();
            systemApp.handleGetStartupSettings(ws);
            assert.deepEqual(contexts(ws), ['Idle', 'IntroAnimation']);
            assert.equal(dialogs.disclaimerActive, false);

            timers.tick(4999);
            assert.deepEqual(contexts(ws), ['Idle', 'IntroAnimation']);

            timers.tick(1);
            assert.deepEqual(contexts(ws), ['Idle', 'IntroAnimation', 'Disclaimer']);
            assert.equal(dialogs.disclaimerActive, true);
            assert.deepEqual(backStack(), []);
        });

        it('leaving for Home during the boot video cancels the pending Disclaimer', (t) => {
            const timers = useMockTimers(t);
            const ws = createMockWs();
            systemApp.handleGetStartupSettings(ws);

            systemApp.handleIntentHome(ws);
            timers.tick(10000);
            assert.deepEqual(contexts(ws), ['Idle', 'IntroAnimation', 'HomeScreen']);
        });
    });

    describe('Home and the Disclaimer', () => {
        it('Global.IntentHome resets the back stack and dismisses the Disclaimer', () => {
            dialogs.disclaimerActive = true;
            setBackStack(['system', 'Applications']);
            const ws = createMockWs();

            events['Global.IntentHome'](ws);

            assert.equal(dialogs.disclaimerActive, false);
            assert.deepEqual(contextPaths(ws), ['system/HomeScreen']);
            assert.deepEqual(backStack(), ['HomeScreen']);
        });

        it('agreeing to the Disclaimer without a pending warning just goes Home', () => {
            dialogs.disclaimerActive = true;
            const ws = createMockWs();
            systemApp.dismissDisclaimer(ws);
            assert.deepEqual(contextPaths(ws), ['system/HomeScreen']);
            assert.equal(dialogs.disclaimerActive, false);
            assert.deepEqual(backStack(), ['HomeScreen']);
        });

        it('the shared Yes answers the Disclaimer, and No answers nothing here', () => {
            assert.deepEqual(systemApp.dialogAnswers.yes, [
                ['disclaimerActive', systemApp.dismissDisclaimer]
            ]);
            assert.deepEqual(systemApp.dialogAnswers.no, []);
        });
    });

    describe('the temperature warning', () => {
        it('opens once, outside the back stack', () => {
            const ws = createMockWs();
            systemApp.requestSystemWarning(ws);
            assert.deepEqual(contextPaths(ws), ['system/SystemWarning']);
            assert.equal(systemApp.isSystemWarningOpen(ws), true);
            assert.deepEqual(backStack(), [], 'a transient dialog');

            systemApp.requestSystemWarning(ws);
            assert.deepEqual(contexts(ws), ['SystemWarning'], 'a second request is ignored');
        });

        for (const flag of ['introAnimationActive', 'disclaimerActive']) {
            it(`waits while ${flag}, and appears after Home once the Disclaimer is agreed to`, () => {
                const ws = createMockWs();
                dialogs[flag] = true;
                systemApp.requestSystemWarning(ws);
                assert.deepEqual(ws.messages, []);
                assert.equal(systemApp.isSystemWarningOpen(ws), false);

                dialogs.introAnimationActive = false;
                dialogs.disclaimerActive = true;
                systemApp.dismissDisclaimer(ws);
                assert.deepEqual(contexts(ws), ['HomeScreen', 'SystemWarning']);
                assert.equal(systemApp.isSystemWarningOpen(ws), true);
            });
        }

        it('OK goes Home, clears the back stack, and allows the next warning', () => {
            const ws = createMockWs();
            systemApp.requestSystemWarning(ws);
            setBackStack(['system', 'Applications']);
            systemApp.dismissSystemWarning(ws);

            assert.equal(systemApp.isSystemWarningOpen(ws), false);
            assert.equal(contexts(ws).at(-1), 'HomeScreen');
            assert.deepEqual(backStack(), ['HomeScreen']);

            systemApp.requestSystemWarning(ws);
            assert.equal(systemApp.isSystemWarningOpen(ws), true);
        });

        it('each GUI connection has its own warning', () => {
            const first = createMockWs();
            const second = createMockWs();
            systemApp.requestSystemWarning(first);
            assert.equal(systemApp.isSystemWarningOpen(second), false);
            systemApp.requestSystemWarning(second);
            assert.deepEqual(contexts(second), ['SystemWarning']);
            systemApp.dismissSystemWarning(first);
            assert.equal(systemApp.isSystemWarningOpen(second), true);
        });
    });

    describe('Applications', () => {
        it('the state reports every application tile', () => {
            const ws = createMockWs();
            systemApp.sendApplicationsState(ws);
            const appNames = ws.messages
                .filter((m) => m.msgId === 'StatusMenu')
                .map((m) => m.params.payload.statusMenu.appName);
            for (const name of ['ecoenergy', 'schedmaint', 'carplay']) {
                assert.ok(appNames.includes(name), name);
            }
        });

        it('no BT audio availability is invented: the start-up sends no StatusMenu for btaudio', () => {
            const ws = createMockWs();
            systemApp.sendApplicationsState(ws);
            assert.deepEqual(
                ws.messages.filter(
                    (m) =>
                        m.msgId === 'StatusMenu' &&
                        m.params.payload.statusMenu.appName === 'btaudio'
                ),
                []
            );
        });

        it('SelectApplications refreshes the state and opens Applications', () => {
            const ws = createMockWs();
            events.SelectApplications(ws);
            assert.ok(msgIds(ws).includes('StatusMenu'));
            assert.deepEqual(contextPaths(ws), ['system/Applications']);
        });

        // The StatusMenuVisible state and the StatusMenu availability of the two projection tiles.
        function projectionMessages(ws) {
            const tiles = { carplay: {}, androidauto: {} };
            for (const m of ws.messages) {
                if (m.msgId === 'StatusMenuVisible' && tiles[m.params.payload.appName]) {
                    tiles[m.params.payload.appName].visible = m.params.payload.state;
                }
                if (m.msgId === 'StatusMenu' && tiles[m.params.payload.statusMenu.appName]) {
                    tiles[m.params.payload.statusMenu.appName].status =
                        m.params.payload.statusMenu.appStatus;
                }
            }
            return tiles;
        }

        it('CarPlay and Android Auto are visible only with the USB hub scheme 4', () => {
            const ws = createMockWs();
            systemApp.sendApplicationsState(ws);
            assert.deepEqual(projectionMessages(ws), {
                carplay: { visible: 'Visible', status: 'Unavailable' },
                androidauto: { visible: 'Visible', status: 'Unavailable' }
            });
        });

        it('the hub schemes 0, 1 and 2 hide the tiles; scheme 0 sends no event for Android Auto', () => {
            for (const [scheme, expected] of [
                [0, { carplay: 'Hidden', androidauto: undefined }],
                [1, { carplay: 'Hidden', androidauto: 'Hidden' }],
                [2, { carplay: 'Hidden', androidauto: 'Hidden' }]
            ]) {
                withProfile({ headUnit: { usbHubScheme: scheme, carPlayAndroidAuto: undefined } });
                const ws = createMockWs();
                systemApp.sendApplicationsState(ws);
                const tiles = projectionMessages(ws);
                assert.equal(tiles.carplay.visible, expected.carplay, `carplay, scheme ${scheme}`);
                assert.equal(
                    tiles.androidauto.visible,
                    expected.androidauto,
                    `AA, scheme ${scheme}`
                );
            }
        });

        it('the Entertainment phone items are not part of the Applications state (services/statusMenu.js sends them)', () => {
            const ws = createMockWs();
            systemApp.sendApplicationsState(ws);
            const names = ws.messages
                .filter((m) => m.msgId === 'StatusMenu')
                .map((m) => m.params.payload.statusMenu.appName);
            for (const name of ['stitcher', 'aharadio', 'pandora', 'btaudio']) {
                assert.ok(!names.includes(name), name);
            }
        });

        it('the Applications screen events open their application', () => {
            for (const [eventId, expected] of [
                ['SelectEntertainment', 'system/Entertainment'],
                ['SelectCommunication', 'system/Communication'],
                ['SelectWarnGuide', 'warnguide/WarningList'],
                ['SelectSchedMaint', 'schedmaint/MaintenanceList'],
                ['SelectEcoEnergy', 'ecoenergy/ControlStatus']
            ]) {
                const ws = createMockWs();
                events[eventId](ws);
                assert.deepEqual(contextPaths(ws), [expected], eventId);
            }
        });

        it('SelectVehicleStatusMonitor refreshes the tile state first, then opens the monitor', () => {
            const ws = createMockWs();
            events.SelectVehicleStatusMonitor(ws);

            assert.deepEqual(contextPaths(ws), ['system/VehicleStatusMonitor']);
            const firstContext = ws.messages.findIndex((m) => m.msgType === 'ctxtChg');
            const lastStatus = ws.messages.map((m) => m.msgId).lastIndexOf('StatusMenu');
            assert.ok(lastStatus >= 0 && lastStatus < firstContext, 'the state comes first');
        });

        it('SelectNavigation sends nothing (navigation is a separate, unemulated app)', () => {
            const ws = createMockWs();
            events.SelectNavigation(ws);
            assert.deepEqual(ws.messages, []);
        });
    });

    describe('Entertainment items without an application', () => {
        function selectBTAudio({ bluetooth, phone }) {
            withProfile({ signals: { phone: { bluetoothConnected: phone } } });
            settings.currentSettings.bluetooth = bluetooth;
            const ws = createMockWs();
            events.SelectBTAudio(ws);
            return ws;
        }

        it('BT Audio without a connected phone opens the No Device window, like Stitcher', () => {
            for (const [bluetooth, phone] of [
                ['On', false],
                ['Off', true],
                ['Off', false]
            ]) {
                assert.deepEqual(
                    contextPaths(selectBTAudio({ bluetooth, phone })),
                    ['system/NoDevice'],
                    `${bluetooth} ${phone}`
                );
            }
        });

        it('BT Audio with a connected phone opens nothing until the application exists', (t) => {
            const logs = captureLogs(t, 'info');
            assert.deepEqual(selectBTAudio({ bluetooth: 'On', phone: true }).messages, []);
            assert.ok(logs.find({ level: 'info', message: /SelectBTAudio is not emulated/ }));
        });
    });

    describe('Aha and Pandora items', () => {
        function select(eventId, { destination, model = 'J78A', phone }) {
            withProfile({
                car: { destination, model },
                signals: { phone: { bluetoothConnected: phone } }
            });
            settings.currentSettings.bluetooth = 'On';
            const ws = createMockWs();
            events[eventId](ws);
            return ws;
        }
        const alerts = (ws) => ws.messages.filter((m) => m.msgType === 'alert');

        it('without a phone both open the No Device window', () => {
            for (const eventId of ['SelectAhaRadio', 'SelectPandora']) {
                const ws = select(eventId, { destination: 'NA', phone: false });
                assert.deepEqual(contextPaths(ws), ['system/NoDevice'], eventId);
            }
        });

        it('an available item leads nowhere until its application exists', (t) => {
            const logs = captureLogs(t, 'info');
            assert.deepEqual(
                select('SelectAhaRadio', { destination: 'EU', phone: true }).messages,
                []
            );
            assert.ok(logs.find({ level: 'info', message: /SelectAhaRadio is not emulated/ }));
            assert.deepEqual(
                select('SelectPandora', { destination: 'NA', phone: true }).messages,
                []
            );
            assert.ok(logs.find({ level: 'info', message: /SelectPandora is not emulated/ }));
        });

        it('Aha with a phone but not for the vehicle (Canada with J03G) gives System_NoAhaRadio_Alert', () => {
            const ws = select('SelectAhaRadio', { destination: 'CA', model: 'J03G', phone: true });
            assert.deepEqual(contextPaths(ws), []);
            assert.deepEqual(
                alerts(ws).map((m) => [m.uiaId, m.alertId]),
                [['system', 'System_NoAhaRadio_Alert']]
            );
        });

        it('Pandora with a phone in Europe (destination 3) gives System_NoPandora_Alert', () => {
            const ws = select('SelectPandora', { destination: 'EU', phone: true });
            assert.deepEqual(
                alerts(ws).map((m) => m.alertId),
                ['System_NoPandora_Alert']
            );
        });
    });

    describe('Timeout and Drive Record', () => {
        it('Timeout closes only the Disclaimer', () => {
            const ws = createMockWs();
            events.Timeout(ws);
            assert.deepEqual(ws.messages, []);

            dialogs.disclaimerActive = true;
            events.Timeout(ws);
            assert.equal(dialogs.disclaimerActive, false);
            assert.deepEqual(contexts(ws), ['HomeScreen']);
        });

        it('Drive Record opens the vdt Drive Chart Details', () => {
            const ws = createMockWs();
            events.SelectDriveRecord(ws);
            assert.deepEqual(contextPaths(ws), ['vdt/DriveChartDetails']);
        });
    });

    describe('Connect in the No Device window', () => {
        it('closes the window and opens the Bluetooth list in its place', () => {
            setBackStack(['system', 'Entertainment'], ['system', 'NoDevice']);
            const ws = createMockWs();
            events.SelectConnect(ws);

            assert.deepEqual(contextPaths(ws), ['btpairing/BTConnectionManager']);
            // Back from Bluetooth returns to the Entertainment list, not to the closed window.
            assert.deepEqual(backStack(), ['Entertainment', 'BTConnectionManager']);
        });

        it('leaves the stack alone when No Device is not on top', () => {
            setBackStack(['system', 'Entertainment']);
            events.SelectConnect(createMockWs());
            assert.deepEqual(backStack(), ['Entertainment', 'BTConnectionManager']);
        });

        it('does not pop a NoDevice context of another application', () => {
            setBackStack(['stitcher', 'NoDevice']);
            events.SelectConnect(createMockWs());
            assert.deepEqual(backStack(), ['NoDevice', 'BTConnectionManager']);
        });

        it('works with an empty stack', () => {
            const ws = createMockWs();
            events.SelectConnect(ws);
            assert.deepEqual(contextPaths(ws), ['btpairing/BTConnectionManager']);
            assert.deepEqual(backStack(), ['BTConnectionManager']);
        });
    });

    describe('Settings', () => {
        it('SelectSettings opens the HUD tab that matches the fitted HUD type', () => {
            for (const [hudType, expected] of [
                ['CHUD_mono', 'vehsettings/HUDTab'],
                ['CHUD_color', 'vehsettings/HUDTabJ36'],
                ['WHUD_color', 'vehsettings/HUDTabJ78']
            ]) {
                withProfile({ signals: { hud: { type: hudType } } });
                const ws = createMockWs();
                systemApp.handleSelectSettings(ws);
                assert.deepEqual(contextPaths(ws), [expected], hudType);
            }
        });

        it('SelectSettings opens the plain HUD tab for a HUD whose type was not received', () => {
            withProfile({ signals: { hud: { type: null } } });
            const ws = createMockWs();
            systemApp.handleSelectSettings(ws);
            assert.deepEqual(contextPaths(ws), ['vehsettings/HUDTab']);
        });

        it('SelectSettings opens the Display tab when no HUD is installed', () => {
            withProfile({ signals: { hud: { installed: false } } });
            const ws = createMockWs();
            systemApp.handleSelectSettings(ws);
            assert.deepEqual(contextPaths(ws), ['syssettings/DisplayTab']);
        });

        it('each Settings tab event opens its tab', () => {
            for (const [tab, expected] of [
                ['Display', 'syssettings/DisplayTab'],
                ['Safety', 'vehsettings/SafetyTab'],
                ['Sound', 'audiosettings/SoundTab'],
                ['Clock', 'syssettings/ClockTab'],
                ['Vehicle', 'vehsettings/VehicleSettingsTab'],
                ['Devices', 'syssettings/DevicesTab'],
                ['System', 'syssettings/SystemTab']
            ]) {
                const ws = createMockWs();
                events['Global.IntentSettingsTab'](ws, { payload: { settingsTab: tab } });
                assert.deepEqual(contextPaths(ws), [expected], tab);
            }
        });

        it('the HUD tab follows the HUD type, not the vehicle model', () => {
            for (const model of ['J78A', 'J72A']) {
                for (const [hudType, expected] of [
                    ['CHUD_mono', 'vehsettings/HUDTab'],
                    ['CHUD_color', 'vehsettings/HUDTabJ36'],
                    ['WHUD_color', 'vehsettings/HUDTabJ78']
                ]) {
                    withProfile({ car: { model }, signals: { hud: { type: hudType } } });
                    const ws = createMockWs();
                    systemApp.handleIntentSettingsTab(ws, { payload: { settingsTab: 'HUD' } });
                    assert.deepEqual(contextPaths(ws), [expected], `${model} ${hudType}`);
                }
            }
        });

        it('the HUD tab without a fitted HUD opens the Display tab', () => {
            withProfile({ signals: { hud: { installed: false } } });
            setBackStack(['vehsettings', 'SafetyTab']);
            const ws = createMockWs();
            systemApp.handleIntentSettingsTab(ws, { payload: { settingsTab: 'HUD' } });
            assert.deepEqual(contextPaths(ws), ['syssettings/DisplayTab']);
            assert.deepEqual(backStackPaths(), ['syssettings/DisplayTab']);
        });

        it('a tab replaces the current entry of the back stack', () => {
            setBackStack(['syssettings', 'DisplayTab']);
            systemApp.handleIntentSettingsTab(createMockWs(), {
                payload: { settingsTab: 'Sound' }
            });
            assert.deepEqual(backStackPaths(), ['audiosettings/SoundTab']);
        });

        it('an unknown tab only drops the current entry, and an empty stack is fine', () => {
            setBackStack(['syssettings', 'DisplayTab']);
            let ws = createMockWs();
            systemApp.handleIntentSettingsTab(ws, { payload: { settingsTab: 'Nope' } });
            assert.deepEqual(ws.messages, []);
            assert.deepEqual(backStack(), []);

            ws = createMockWs();
            systemApp.handleIntentSettingsTab(ws, { payload: { settingsTab: 'Clock' } });
            assert.deepEqual(contextPaths(ws), ['syssettings/ClockTab']);
            assert.deepEqual(backStack(), ['ClockTab']);
        });
    });
});
