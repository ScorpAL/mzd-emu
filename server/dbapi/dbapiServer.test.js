const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { createDbapiHandler, UNKNOWN_METHOD } = require('./dbapiServer');
const plugins = require('./plugins');
const { captureLogs } = require('../testing/logs');
const { createMockWs } = require('../testing/mockWs');

const request = (api, methodName, reqId, params = {}) => ({
    msgType: 'method',
    msgContent: { api, methodName, reqId, params }
});

describe('dbapiServer', () => {
    const handle = createDbapiHandler({
        radio: { FmStationList: (params) => ({ eCode: 0, echoed: params }) }
    });

    it('answers a plugin method with the envelope the GUI reads: api, methodName, reqId and params', () => {
        const ws = createMockWs();
        handle(ws, request('radio', 'FmStationList', 7, { index: 0 }));
        assert.deepEqual(ws.messages, [
            {
                msgType: 'methodResponse',
                msgContent: {
                    api: 'radio',
                    methodName: 'FmStationList',
                    reqId: 7,
                    params: { eCode: 0, echoed: { index: 0 } }
                }
            }
        ]);
    });

    it('echoes each request id, also when several are answered', () => {
        const ws = createMockWs();
        for (const reqId of [1, 2, 3]) {
            handle(ws, request('radio', 'FmStationList', reqId));
        }
        assert.deepEqual(
            ws.messages.map((m) => m.msgContent.reqId),
            [1, 2, 3]
        );
    });

    describe('a request nothing answers', () => {
        const unknown = [
            ['an unknown api', 'nothing', 'FmStationList'],
            ['an unknown method', 'radio', 'NoSuchMethod'],
            ['an api named like an Object member', 'constructor', 'FmStationList'],
            ['a method named like an Object member', 'radio', 'toString']
        ];
        for (const [name, api, methodName] of unknown) {
            it(`${name} gets the error reply with its own ids, and a warning`, (t) => {
                const logs = captureLogs(t, 'warn');
                const ws = createMockWs();
                handle(ws, request(api, methodName, 9));
                assert.deepEqual(ws.messages, [
                    {
                        msgType: 'methodResponse',
                        msgContent: { api, methodName, reqId: 9, params: UNKNOWN_METHOD }
                    }
                ]);
                assert.notEqual(UNKNOWN_METHOD.eCode, 0);
                assert.ok(
                    logs.find({ level: 'warn', scope: 'dbapi', message: /No plugin method/ })
                );
            });
        }

        it('the plugin registry of the emulator has the radio plugin with the FM and AM methods', () => {
            assert.deepEqual(Object.keys(plugins), ['radio']);
            assert.deepEqual(Object.keys(plugins.radio).sort(), [
                'AmAutoMemoryList',
                'AmNowPlayingMetadata',
                'FmNowPlayingMetadata',
                'FmStationList'
            ]);
        });
    });

    it('answers a method that throws with an error reply, so the GUI does not wait', (t) => {
        const logs = captureLogs(t, 'error');
        const failing = createDbapiHandler({
            radio: {
                Broken: () => {
                    throw new Error('bug');
                }
            }
        });
        const ws = createMockWs();
        failing(ws, request('radio', 'Broken', 4));
        assert.equal(ws.messages[0].msgContent.reqId, 4);
        assert.notEqual(ws.messages[0].msgContent.params.eCode, 0);
        assert.ok(logs.find({ level: 'error', scope: 'dbapi', message: /Broken failed: .*bug/ }));
    });

    it('ignores what is no request, with a warning and no reply', (t) => {
        const logs = captureLogs(t, 'warn');
        const ws = createMockWs();
        for (const frame of [
            null,
            {},
            { msgType: 'method' },
            { msgType: 'ping', msgContent: { api: 'a', methodName: 'm', reqId: 1 } },
            { msgType: 'method', msgContent: { api: 'a', methodName: 'm' } },
            { msgType: 'method', msgContent: { api: 5, methodName: 'm', reqId: 1 } }
        ]) {
            handle(ws, frame);
        }
        assert.deepEqual(ws.messages, []);
        assert.ok(logs.find({ level: 'warn', scope: 'dbapi', message: /no method request/ }));
    });
});
