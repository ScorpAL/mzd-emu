const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const dispatcher = require('./dispatcher');
const commonApp = require('./uia/commonApp');
const coldStart = require('./services/coldStart');
const settings = require('./services/settings');
const systemApp = require('./uia/systemApp');
const syssettingsApp = require('./uia/syssettingsApp');
const sysupdateApp = require('./uia/sysupdateApp');
const vehsettingsApp = require('./uia/vehsettingsApp');
const { createMockWs, contexts, contextPaths, msgIds } = require('../testing/mockWs');
const { useCleanState, setBackStack, backStack } = require('../testing/state');
const { captureLogs } = require('../testing/logs');

// Sends one GUI event through the dispatcher and returns the fake socket with the answers.
function dispatch(uiaId, eventId, params = {}) {
    const ws = createMockWs();
    assert.equal(dispatcher(ws, uiaId, eventId, params), true, 'the dispatcher always answers');
    return ws;
}

describe('dispatcher', () => {
    useCleanState();
    // The simulated boot wait would defer every startup reply in these synchronous tests.
    before(() => {
        coldStart.config.bootDelayMs = 0;
    });

    describe('the event tables', () => {
        it('every application has its own table named by its uiaId', () => {
            for (const name of [
                'system',
                'syssettings',
                'vehsettings',
                'audiosettings',
                'btpairing',
                'netmgmt',
                'sysupdate',
                'ecoenergy',
                'schedmaint',
                'stitcher'
            ]) {
                const app = require(`./uia/${name}App`);
                assert.equal(app.uiaId, name);
                assert.deepEqual(
                    Object.keys(dispatcher.eventTables[name]).sort(),
                    Object.keys(app.events)
                        .filter((eventId) => !eventId.startsWith('Global.'))
                        .sort()
                );
            }
            assert.equal(commonApp.uiaId, 'common');
        });

        it('the Global.* events of every application are in the common table', () => {
            for (const eventId of [
                'Global.GoBack',
                'Global.InitGui',
                'Global.GetStartupSettings'
            ]) {
                assert.ok(eventId in dispatcher.eventTables.common, eventId);
            }
            assert.equal('Global.InitGui' in dispatcher.eventTables.system, false);
        });

        it('a player button that the sources share calls the handler of each of them, in order', () => {
            const calls = [];
            const tables = dispatcher.buildEventTables([
                {
                    uiaId: 'cd',
                    sharedEvents: ['Global.Next'],
                    events: { 'Global.Next': (...args) => calls.push(['cd', ...args]) }
                },
                {
                    uiaId: 'usbaudio',
                    sharedEvents: ['Global.Next'],
                    events: { 'Global.Next': (...args) => calls.push(['usb', ...args]) }
                }
            ]);
            tables.common['Global.Next']('ws', 'params');
            assert.deepEqual(calls, [
                ['cd', 'ws', 'params'],
                ['usb', 'ws', 'params']
            ]);
        });

        it('a Global event is shared only when every owner says so', () => {
            const handler = () => {};
            assert.throws(
                () =>
                    dispatcher.buildEventTables([
                        {
                            uiaId: 'cd',
                            sharedEvents: ['Global.Next'],
                            events: { 'Global.Next': handler }
                        },
                        { uiaId: 'other', events: { 'Global.Next': handler } }
                    ]),
                /twice by common: Global\.Next/
            );
        });

        it('the real tables share the four player buttons between the CD and the USB audio application', () => {
            for (const eventId of [
                'Global.Pause',
                'Global.Resume',
                'Global.Next',
                'Global.Previous'
            ]) {
                assert.ok(require('./uia/cdApp').sharedEvents.includes(eventId), eventId);
                assert.ok(require('./uia/usbaudioApp').sharedEvents.includes(eventId), eventId);
            }
        });

        it('buildEventTables refuses an event listed twice by one application', () => {
            const handler = () => {};
            assert.throws(
                () =>
                    dispatcher.buildEventTables([
                        { uiaId: 'fmradio', events: { Foo: handler } },
                        { uiaId: 'fmradio', events: { Foo: handler } }
                    ]),
                /twice by fmradio: Foo/
            );
        });

        it('two applications may own the same event id', () => {
            const fm = () => 'fm';
            const am = () => 'am';
            const tables = dispatcher.buildEventTables([
                { uiaId: 'fmradio', events: { SelectSeekNext: fm } },
                { uiaId: 'amradio', events: { SelectSeekNext: am } }
            ]);
            assert.equal(tables.fmradio.SelectSeekNext, fm);
            assert.equal(tables.amradio.SelectSeekNext, am);
        });

        it('an event reaches the table of its sender, even when another application has the same id', (t) => {
            const seen = [];
            const tables = dispatcher.eventTables;
            t.after(() => {
                delete tables.fmradio;
                delete tables.amradio;
            });
            tables.fmradio = { SelectSeekNext: (ws, params, uiaId) => seen.push(`fm ${uiaId}`) };
            tables.amradio = { SelectSeekNext: (ws, params, uiaId) => seen.push(`am ${uiaId}`) };
            dispatch('amradio', 'SelectSeekNext');
            dispatch('fmradio', 'SelectSeekNext');
            assert.deepEqual(seen, ['am amradio', 'fm fmradio']);
        });

        it('the common table answers the common sender, in either spelling', () => {
            for (const sender of ['common', 'Common']) {
                const ws = dispatch(sender, 'Global.GetStartupSettings');
                systemApp.cancelColdStart(ws);
                assert.ok(msgIds(ws).includes('Region'), sender);
            }
        });

        it('a Global.* event reaches the common table whichever application sends it', () => {
            // (The handlers of Global.Yes/No/Cancel still look at the sender; GoBack does not.)
            setBackStack(['system', 'Applications'], ['system', 'Entertainment']);
            assert.deepEqual(contexts(dispatch('system', 'Global.GoBack')), ['Applications']);
        });

        it('an event of another application is answered through its row in routing.js', () => {
            assert.deepEqual(contexts(dispatch('syssettings', 'SelectVersion')), ['SoftwareInfo']);
        });

        it('only own properties count: ids named like members of Object.prototype are unknown', (t) => {
            captureLogs(t, 'error');
            for (const [uiaId, eventId] of [
                ['constructor', 'name'],
                ['constructor', 'Select'],
                ['system', 'toString'],
                ['system', 'constructor'],
                ['common', 'Global.toString'],
                ['__proto__', 'toString']
            ]) {
                assert.deepEqual(dispatch(uiaId, eventId).messages, [], `${uiaId} ${eventId}`);
            }
        });

        it('events owned by an application are routed to it', () => {
            assert.deepEqual(contextPaths(dispatch('system', 'SelectApplications')), [
                'system/Applications'
            ]);
            assert.deepEqual(contexts(dispatch('vehsettings', 'SelectDRSS')), ['DRSS']);
            assert.deepEqual(contexts(dispatch('btpairing', 'SelectBluetooth')), [
                'BTConnectionManager'
            ]);
            // SelectTimeZone is the firmware's own context name, opened as-is.
            assert.deepEqual(contexts(dispatch('syssettings', 'SelectTimeZone')), [
                'SelectTimeZone'
            ]);
            assert.ok(dispatch('syssettings', 'SetAppleCarPlay').messages.length > 0);
        });

        it('SelectDisplayOff and SelectDisplayClock are native no-ops', () => {
            assert.deepEqual(dispatch('syssettings', 'SelectDisplayOff').messages, []);
            assert.deepEqual(dispatch('syssettings', 'SelectDisplayClock').messages, []);
        });
    });

    describe('events no application owns', () => {
        it('an unlisted "SelectXyz" never opens context Xyz, for any sender', (t) => {
            captureLogs(t, 'error');
            for (const uiaId of ['system', 'syssettings', 'netmgmt', 'vehsettings', 'stitcher']) {
                assert.deepEqual(dispatch(uiaId, 'SelectFoobar').messages, [], uiaId);
            }
        });

        it('every other event is unknown: warned about and never turned into a context change', (t) => {
            const logs = captureLogs(t, 'warn');
            for (const [uiaId, eventId] of [
                ['system', 'SelectFoobar'],
                ['vehsettings', 'SelectFoobar'],
                ['fmradio', 'SelectSeekNext'],
                ['xmdata', 'SelectCity'],
                ['system', 'SomethingElseEntirely'],
                ['common', 'TotallyUnknownEvent']
            ]) {
                assert.deepEqual(dispatch(uiaId, eventId).messages, []);
                assert.ok(
                    logs.find({
                        level: 'warn',
                        scope: 'dispatcher',
                        message: `unhandled ${eventId} from ${uiaId}`
                    }),
                    `${uiaId} ${eventId}`
                );
            }
        });
    });

    describe('startup', () => {
        it('Global.GetStartupSettings runs the full startup sequence', () => {
            const ws = dispatch('system', 'Global.GetStartupSettings');
            systemApp.cancelColdStart(ws);
            assert.ok(msgIds(ws).includes('Region'));
            assert.equal(contexts(ws).at(-1), 'IntroAnimation');
        });
    });

    describe('events shared by several applications', () => {
        it('SelectReset is the eco energy reset confirmation when sent by ecoenergy', () => {
            setBackStack(['ecoenergy', 'FuelConsumption'], ['ecoenergy', 'ResetConfirm']);
            assert.ok(msgIds(dispatch('ecoenergy', 'SelectReset')).includes('ResetSuccess'));
        });

        it('SelectSettings opens the eco energy settings for ecoenergy, otherwise the system Settings', () => {
            assert.deepEqual(contexts(dispatch('ecoenergy', 'SelectSettings')), ['Settings']);
            const [tab] = contexts(dispatch('system', 'SelectSettings'));
            assert.ok(['DisplayTab', 'HUDTab', 'HUDTabJ78'].includes(tab), tab);
        });

        it('Global.Yes dismisses the Disclaimer while it is open', () => {
            systemApp.dialogs.disclaimerActive = true;
            setBackStack(['system', 'Disclaimer']);
            const ws = dispatch('common', 'Global.Yes');
            assert.equal(systemApp.dialogs.disclaimerActive, false);
            assert.deepEqual(contexts(ws), ['HomeScreen']);
        });

        it('Global.Yes answers the HUD reset when that dialog is open', () => {
            vehsettingsApp.dialogs.hudResetConfirmActive = true;
            setBackStack(['vehsettings', 'HUDTab']);
            settings.currentSettings.hudHeight = 4;
            dispatch('common', 'Global.Yes');
            assert.equal(settings.currentSettings.hudHeight, 0);
            assert.equal(vehsettingsApp.dialogs.hudResetConfirmActive, false);
        });

        it('Global.Yes does nothing when no dialog is open and the sender is not ecoenergy', () => {
            assert.deepEqual(dispatch('common', 'Global.Yes').messages, []);
        });

        it('Global.No answers the language confirmation when it is open', () => {
            setBackStack(['syssettings', 'ChangeLanguage'], ['syssettings', 'LanguageConf']);
            syssettingsApp.dialogs.languageConfActive = true;
            dispatch('common', 'Global.No');
            assert.equal(syssettingsApp.dialogs.languageConfActive, false);
            assert.deepEqual(backStack(), ['ChangeLanguage']);
        });

        it('Global.Cancel goes to an open Bluetooth Discoverable screen first', () => {
            setBackStack(['btpairing', 'BTConnectionManager'], ['btpairing', 'Discoverable']);
            dispatch('btpairing', 'Global.Cancel');
            assert.deepEqual(backStack(), ['BTConnectionManager']);
        });

        it('Global.Cancel otherwise closes an open music database update dialog', () => {
            setBackStack(['sysupdate', 'SystemTab'], ['sysupdate', 'SearchMusicDBUpdates']);
            sysupdateApp.dialogs.musicDBUpdateActive = true;
            dispatch('common', 'Global.Cancel');
            assert.equal(sysupdateApp.dialogs.musicDBUpdateActive, false);
            assert.deepEqual(backStack(), ['SystemTab']);
        });

        it('Global.GoBack pops the stack and shows the previous context again', () => {
            setBackStack(['system', 'Applications'], ['system', 'Entertainment']);
            const ws = dispatch('system', 'Global.GoBack');
            assert.deepEqual(backStack(), ['Applications']);
            assert.deepEqual(contexts(ws), ['Applications']);
        });

        it('Global.GoBack clears the SoftwareInfo dialog flag when it leaves that context', () => {
            setBackStack(['sysupdate', 'SystemTab'], ['sysupdate', 'SoftwareInfo']);
            sysupdateApp.dialogs.softwareInfoDialogActive = true;
            dispatch('sysupdate', 'Global.GoBack');
            assert.equal(sysupdateApp.dialogs.softwareInfoDialogActive, false);
        });
    });

    describe('grouped Set* events', () => {
        it('safety, lighting and system settings reach their handler', () => {
            dispatch('vehsettings', 'SetDRSS', { payload: { evData: 'DRSS_On' } });
            assert.equal(settings.currentSettings.drssMode, 'DRSS_On');
            dispatch('vehsettings', 'SetHBC', { payload: { evData: 'HBC_On' } });
            assert.equal(settings.currentSettings.lightingHighBeamControl, 'HBC_On');
            dispatch('syssettings', 'SetTimeFormat', { payload: { formatTime: 'hrs24' } });
            assert.equal(settings.currentSettings.timeFormat, 'hrs24');
        });
    });
});
