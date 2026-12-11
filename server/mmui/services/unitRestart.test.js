const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const unitRestart = require('./unitRestart');

describe('unitRestart', () => {
    it('tells every listener the reason and stops telling one that was removed', () => {
        const seen = [];
        const removeFirst = unitRestart.onRestart((reason) => seen.push(['first', reason]));
        const removeSecond = unitRestart.onRestart((reason) => seen.push(['second', reason]));
        unitRestart.restart('test');
        assert.deepEqual(seen, [
            ['first', 'test'],
            ['second', 'test']
        ]);
        removeFirst();
        unitRestart.restart('again');
        assert.deepEqual(seen.slice(2), [['second', 'again']]);
        removeSecond();
    });

    it('does nothing when nobody listens', () => {
        assert.doesNotThrow(() => unitRestart.restart('nobody'));
    });
});
