const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const dispatcher = require('../dispatcher');
const coldStart = require('../services/coldStart');
const systemApp = require('./systemApp');
const vehsettingsApp = require('./vehsettingsApp');
const { CONTRACT, assertSendMatches } = require('../../testing/guiContract');
const { captureLogs } = require('../../testing/logs');
const { createMockWs } = require('../../testing/mockWs');
const { useCleanState } = require('../../testing/state');

// Everything the system and vehsettings applications send, checked against what the GUI reads
// (server/testing/guiContract.js): the start-up sequence, every state report of vehsettings, and
// every event of both applications, with the payload the GUI sends (evData).
describe('GUI contract of the system and vehsettings applications', () => {
    useCleanState();
    before(() => {
        coldStart.config.bootDelayMs = 0;
    });

    it('the start-up sequence', () => {
        const ws = createMockWs();
        systemApp.handleGetStartupSettings(ws);
        systemApp.cancelColdStart(ws);
        assertSendMatches(ws.messages);
    });

    it('every state report of vehsettings', () => {
        for (const [name, send] of Object.entries(vehsettingsApp)) {
            if (/^send[A-Z]/.test(name)) {
                const ws = createMockWs();
                send(ws);
                assertSendMatches(ws.messages);
            }
        }
    });

    for (const app of [systemApp, vehsettingsApp]) {
        it(`every event of ${app.uiaId}`, () => {
            for (const eventId of Object.keys(app.events)) {
                for (const params of [{ payload: { evData: 'On' } }, { payload: { evData: 1 } }]) {
                    const ws = createMockWs();
                    dispatcher(ws, app.uiaId, eventId, params);
                    systemApp.cancelColdStart(ws);
                    assertSendMatches(ws.messages);
                }
            }
        });
    }

    // Events the GUI sends and the server does not answer yet (they are logged as unhandled). The
    // test says exactly which: a new gap, or a closed one, fails it. The five of vehsettings are names
    // of menu rows that the GUI turns into other events before it sends anything (SetAlarmTiming into
    // SetSpeedAlarm, SetHudBrightnessCalibration into SetHudCalibration, SetLASSoundBeep, Rumble and
    // Vibration into SetLDWSBuzzerVolume, SetLDWSRumbleVolume and SetLASSoundVol).
    const KNOWN_GAPS = {
        system: [],
        fmradio: [],
        amradio: [],
        auxin: [],
        cd: [],
        usbaudio: [],
        aharadio: [],
        stitcher: [],
        vehsettings: [
            'SetAlarmTiming',
            'SetHudBrightnessCalibration',
            'SetLASSoundBeep',
            'SetLASSoundRumble',
            'SetLASSoundVibration'
        ]
    };

    for (const [uiaId, app] of Object.entries(CONTRACT.apps)) {
        it(`every event the GUI of ${uiaId} sends is answered by a table or routing.js row`, (t) => {
            const logs = captureLogs(t, 'warn');
            const unanswered = [];
            for (const eventId of app.events) {
                const before = logs.count({ level: 'warn', scope: 'dispatcher' });
                const ws = createMockWs();
                dispatcher(ws, uiaId, eventId, { payload: { evData: 'On' } });
                systemApp.cancelColdStart(ws);
                ws.close();
                assertSendMatches(ws.messages);
                if (logs.count({ level: 'warn', scope: 'dispatcher' }) > before) {
                    unanswered.push(eventId);
                }
            }
            assert.deepEqual(unanswered, KNOWN_GAPS[uiaId]);
        });
    }
});
