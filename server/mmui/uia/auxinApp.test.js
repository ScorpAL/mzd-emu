const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const auxinApp = require('./auxinApp');
const dispatcher = require('../dispatcher');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const mediaInputs = require('../services/mediaInputs');
const { assertSendMatches } = require('../../testing/guiContract');
const { createMockWs, contextPaths, msgIds } = require('../../testing/mockWs');
const { useCleanState, setBackStack } = require('../../testing/state');

describe('auxinApp', () => {
    useCleanState();

    function opened() {
        auxinApp.register();
        const ws = createMockWs();
        audioSourceManager.activate(ws, 'auxin');
        return ws;
    }

    it('is a source once registered, and available only while something is plugged in', () => {
        assert.equal(statusMenu.isAvailable('auxin'), false);
        auxinApp.register();
        assert.equal(statusMenu.isAvailable('auxin'), false);
        mediaInputs.setAuxPlugged(true);
        assert.equal(statusMenu.isAvailable('auxin'), true);
    });

    it('opens the AuxInActive context', () => {
        mediaInputs.setAuxPlugged(true);
        const ws = opened();
        assert.ok(contextPaths(ws).includes('auxin/AuxInActive'));
        assertSendMatches(ws.messages);
    });

    it('the Source button goes to the Entertainment list, Settings to the Sound tab', () => {
        for (const [eventId, path] of [
            ['SelectSource', 'system/Entertainment'],
            ['SelectSettings', 'audiosettings/SoundTab']
        ]) {
            const ws = createMockWs();
            dispatcher(ws, 'auxin', eventId, {});
            assert.deepEqual(contextPaths(ws), [path]);
        }
    });

    it('reports the plug to a connection that has AUX open', () => {
        mediaInputs.setAuxPlugged(true);
        const ws = opened();
        ws.messages.length = 0;
        mediaInputs.setAuxPlugged(false);
        assert.ok(msgIds(ws).includes('Sbn_DeviceStatus'));
        const status = ws.messages.find((m) => m.msgId === 'Sbn_DeviceStatus');
        assert.equal(status.params.payload.status, 'DISCONNECTED');
        mediaInputs.setAuxPlugged(true);
        const again = ws.messages.filter((m) => m.msgId === 'Sbn_DeviceStatus').pop();
        assert.equal(again.params.payload.status, 'CONNECTED_IDLE');
    });

    it('pulling the plug while AUX is on screen shows the removed wink and leaves to the list', () => {
        mediaInputs.setAuxPlugged(true);
        const ws = opened();
        setBackStack(['auxin', 'AuxInActive']);
        ws.messages.length = 0;
        mediaInputs.setAuxPlugged(false);
        const alert = ws.messages.find((m) => m.msgType === 'alert');
        assert.equal(alert.alertId, 'GUI_AuxRemoved_Alert');
        assert.deepEqual(contextPaths(ws), ['system/Entertainment']);
    });
});
