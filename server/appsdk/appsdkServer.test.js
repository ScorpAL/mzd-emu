const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { createAppsdkHandler, UNKNOWN_METHOD } = require('./appsdkServer');
const { captureLogs } = require('../testing/logs');
const { createMockWs } = require('../testing/mockWs');

const request = (serviceName, methodName, reqId, params = {}) => ({
    msgType: 'method',
    serviceName,
    methodName,
    reqId,
    params
});

describe('appsdkServer', () => {
    const handle = createAppsdkHandler({
        msg: { Connect: (params) => ({ status: 100, echoed: params }) }
    });

    it('answers a service method with a flat frame: serviceName, methodName, reqId and params', () => {
        const ws = createMockWs();
        handle(ws, request('msg', 'Connect', 3, { client_type_in: 4 }));
        assert.deepEqual(ws.messages, [
            {
                msgType: 'methodResponse',
                serviceName: 'msg',
                methodName: 'Connect',
                reqId: 3,
                params: { status: 100, echoed: { client_type_in: 4 } }
            }
        ]);
    });

    describe('a request nothing answers', () => {
        const unknown = [
            ['an unknown service', 'nothing', 'Connect'],
            ['an unknown method', 'msg', 'NoSuchMethod'],
            ['a service named like an Object member', 'constructor', 'Connect'],
            ['a method named like an Object member', 'msg', 'hasOwnProperty']
        ];
        for (const [name, serviceName, methodName] of unknown) {
            it(`${name} gets methodErrorResponse with its own ids, and a warning`, (t) => {
                const logs = captureLogs(t, 'warn');
                const ws = createMockWs();
                handle(ws, request(serviceName, methodName, 5));
                assert.deepEqual(ws.messages, [
                    {
                        msgType: 'methodErrorResponse',
                        serviceName,
                        methodName,
                        reqId: 5,
                        errorType: UNKNOWN_METHOD
                    }
                ]);
                assert.ok(
                    logs.find({ level: 'warn', scope: 'appsdk', message: /No service method/ })
                );
            });
        }
    });

    it('answers a method that throws with an error frame, so the GUI does not wait', (t) => {
        const logs = captureLogs(t, 'error');
        const failing = createAppsdkHandler({
            msg: {
                Broken: () => {
                    throw new Error('bug');
                }
            }
        });
        const ws = createMockWs();
        failing(ws, request('msg', 'Broken', 8));
        assert.equal(ws.messages[0].msgType, 'methodErrorResponse');
        assert.equal(ws.messages[0].reqId, 8);
        assert.ok(logs.find({ level: 'error', scope: 'appsdk', message: /Broken failed: .*bug/ }));
    });

    it('ignores what is no request, with a warning and no reply', (t) => {
        const logs = captureLogs(t, 'warn');
        const ws = createMockWs();
        for (const frame of [
            null,
            {},
            { msgType: 'method' },
            { msgType: 'ping', serviceName: 'msg', methodName: 'Connect', reqId: 1 },
            { msgType: 'method', serviceName: 'msg', methodName: 'Connect' },
            { msgType: 'method', serviceName: 7, methodName: 'Connect', reqId: 1 }
        ]) {
            handle(ws, frame);
        }
        assert.deepEqual(ws.messages, []);
        assert.ok(logs.find({ level: 'warn', scope: 'appsdk', message: /no method request/ }));
    });
});
