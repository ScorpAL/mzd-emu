const test = require('node:test');
const assert = require('node:assert/strict');
const { createSocketClient } = require('./socket.js');

function setup() {
    const sockets = [];
    class FakeSocket {
        constructor(url) {
            this.url = url;
            this.readyState = 0;
            this.sent = [];
            this.closed = false;
            sockets.push(this);
        }
        send(data) {
            this.sent.push(data);
        }
        close() {
            this.closed = true;
            this.readyState = 3;
        }
        open() {
            this.readyState = 1;
            this.onopen();
        }
        drop() {
            this.readyState = 3;
            this.onclose();
        }
    }
    const timers = [];
    const setTimeoutImpl = (fn, ms) => {
        const timer = { fn, ms, cleared: false };
        timers.push(timer);
        return timer;
    };
    const clearTimeoutImpl = (timer) => {
        timer.cleared = true;
    };
    const statuses = [];
    const messages = [];
    const client = createSocketClient({
        url: 'ws://host:1',
        WebSocketImpl: FakeSocket,
        setTimeoutImpl,
        clearTimeoutImpl,
        onStatus: (status) => statuses.push(status),
        onMessage: (message) => messages.push(message)
    });
    const fire = () => {
        const pending = timers.filter((timer) => !timer.cleared && !timer.fired);
        const timer = pending[pending.length - 1];
        timer.fired = true;
        timer.fn();
    };
    return { client, sockets, timers, statuses, messages, fire };
}

test('connect reports connecting and open', () => {
    const { client, sockets, statuses } = setup();
    client.connect();
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].url, 'ws://host:1');
    sockets[0].open();
    assert.deepEqual(statuses, ['connecting', 'open']);
});

test('reconnect delays grow 500, 1000, 2000, 4000, 5000, 5000', () => {
    const { client, sockets, timers, statuses, fire } = setup();
    client.connect();
    for (let i = 0; i < 6; i++) {
        sockets[sockets.length - 1].drop();
        fire();
    }
    assert.deepEqual(
        timers.map((timer) => timer.ms),
        [500, 1000, 2000, 4000, 5000, 5000]
    );
    assert.equal(sockets.length, 7);
    assert.equal(statuses[0], 'connecting');
    assert.ok(statuses.slice(1).every((status) => status === 'retrying'));
});

test('the delay resets after a successful open', () => {
    const { client, sockets, timers, fire } = setup();
    client.connect();
    sockets[0].drop();
    fire();
    sockets[1].drop();
    fire();
    sockets[2].open();
    sockets[2].drop();
    assert.deepEqual(
        timers.map((timer) => timer.ms),
        [500, 1000, 500]
    );
});

test('send returns false unless the socket is open', () => {
    const { client, sockets } = setup();
    assert.equal(client.send({ type: 'a' }), false);
    client.connect();
    assert.equal(client.send({ type: 'a' }), false);
    sockets[0].open();
    assert.equal(client.send({ type: 'a', value: 1 }), true);
    assert.deepEqual(sockets[0].sent, ['{"type":"a","value":1}']);
    sockets[0].drop();
    assert.equal(client.send({ type: 'a' }), false);
});

test('messages are parsed and bad ones are ignored', () => {
    const { client, sockets, messages } = setup();
    client.connect();
    sockets[0].onmessage({ data: '{"type":"temperature","state":{"a":1}}' });
    sockets[0].onmessage({ data: 'not json' });
    assert.deepEqual(messages, [{ type: 'temperature', state: { a: 1 } }]);
});

test('close stops retries and closes the socket', () => {
    const { client, sockets, timers, statuses } = setup();
    client.connect();
    sockets[0].drop();
    assert.equal(timers.length, 1);
    client.close();
    assert.equal(timers[0].cleared, true);
    assert.equal(sockets.length, 1);

    const second = setup();
    second.client.connect();
    second.sockets[0].open();
    second.client.close();
    assert.equal(second.sockets[0].closed, true);
    assert.equal(second.timers.length, 0);
    assert.deepEqual(second.statuses, ['connecting', 'open']);
    assert.deepEqual(statuses, ['connecting', 'retrying']);
});
