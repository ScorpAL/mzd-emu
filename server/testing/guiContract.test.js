const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { CONTRACT, problemsOf, assertSendMatches } = require('./guiContract');
const { createMockWs } = require('./mockWs');

// The frames of a message the way the MMUI sends it.
function sendMsg(ws, uiaId, msgId, payload) {
    ws.send(JSON.stringify({ msgType: 'msg', uiaId, msgId, params: { payload } }));
}

describe('GUI contract helper', () => {
    it('accepts a message with exactly the keys the GUI reads', () => {
        const ws = createMockWs();
        sendMsg(ws, 'vehsettings', 'IgnitionStatus', { evData: 1 });
        sendMsg(ws, 'system', 'StatusMenu', {
            statusMenu: { appName: 'a', appStatus: 'Available' }
        });
        assertSendMatches(ws.messages);
    });

    it('catches a wrong key (the value is under evData, not under value)', () => {
        const ws = createMockWs();
        sendMsg(ws, 'vehsettings', 'IgnitionStatus', { value: 1 });
        const problems = problemsOf(ws.messages);
        assert.equal(problems.length, 2);
        assert.match(problems[0], /payload\.evData is missing/);
        assert.match(problems[1], /payload\.value is not read by the GUI/);
        assert.throws(() => assertSendMatches(ws.messages), /payload\.evData is missing/);
    });

    it('catches a nested key that is missing or extra', () => {
        const ws = createMockWs();
        sendMsg(ws, 'system', 'StatusMenu', { statusMenu: { appName: 'a', status: 'Available' } });
        const problems = problemsOf(ws.messages);
        assert.match(problems[0], /payload\.statusMenu\.appStatus is missing/);
        assert.match(problems[1], /payload\.statusMenu\.status is not read/);
    });

    it('catches a message the GUI has no handler for', () => {
        const ws = createMockWs();
        sendMsg(ws, 'system', 'StatusMenuRadio', { evData: 1 });
        assert.match(problemsOf(ws.messages)[0], /the GUI reads no such message/);
    });

    it('catches a context the GUI does not have', () => {
        const ws = createMockWs();
        ws.send(JSON.stringify({ msgType: 'ctxtChg', uiaId: 'system', ctxtId: 'RadioFM' }));
        ws.send(JSON.stringify({ msgType: 'ctxtChg', uiaId: 'system', ctxtId: 'Entertainment' }));
        assert.deepEqual(problemsOf(ws.messages), [
            '#0 system/RadioFM: the GUI has no such context'
        ]);
    });

    it('does not judge an application that is not in the table', () => {
        const ws = createMockWs();
        sendMsg(ws, 'btaudio', 'Anything', { whatever: 1 });
        ws.send(JSON.stringify({ msgType: 'ctxtChg', uiaId: 'btaudio', ctxtId: 'NoSuchContext' }));
        assert.equal('btaudio' in CONTRACT.apps, false);
        assertSendMatches(ws.messages);
    });

    it('catches a value outside the enum of a key', () => {
        const ws = createMockWs();
        sendMsg(ws, 'fmradio', 'ScanStatus', { ScanOn: true });
        sendMsg(ws, 'fmradio', 'RadioTunerStatus', {
            radioTunerStatus: {
                freq: 87.7,
                stationName: '',
                relayName: '',
                nickName: '',
                operationMode: 0,
                picode: 0
            }
        });
        const problems = problemsOf(ws.messages);
        assert.equal(problems.length, 1);
        assert.match(problems[0], /operationMode is 0, not one of NORMAL_MODE/);
    });

    it('accepts a key that the row lists as optional, with or without it, and still refuses others', () => {
        const ws = createMockWs();
        const base = { status: 'Connected', usb: 'A', name: 'n', deviceId: 1, type: 'UMASS' };
        sendMsg(ws, 'usbaudio', 'TimedSbn_ConnectionStatus', base);
        sendMsg(ws, 'usbaudio', 'TimedSbn_ConnectionStatus', { ...base, reason: 'User' });
        assertSendMatches(ws.messages);
        sendMsg(ws, 'usbaudio', 'TimedSbn_ConnectionStatus', { ...base, other: 1 });
        assert.match(problemsOf(ws.messages).join('\n'), /payload\.other is not read/);
    });

    it('lets a context change to Idle pass: the GUI ignores it', () => {
        const ws = createMockWs();
        ws.send(JSON.stringify({ msgType: 'ctxtChg', uiaId: 'fmradio', ctxtId: 'Idle' }));
        assertSendMatches(ws.messages);
    });

    it('ignores the frames that are neither messages nor context changes', () => {
        const ws = createMockWs();
        ws.send(JSON.stringify({ msgType: 'transition', enabled: true }));
        assertSendMatches(ws.messages);
    });
});
