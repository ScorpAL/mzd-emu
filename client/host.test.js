const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const path = require('node:path');

describe('host.js source', () => {
    it('never reaches into the GUI frame', () => {
        const source = fs.readFileSync(path.join(__dirname, 'host.js'), 'utf8');
        assert.doesNotMatch(source, /contentWindow|contentDocument|postMessage/);
    });
});

describe('host.js restart', () => {
    const vm = require('node:vm');
    const source = fs.readFileSync(path.join(__dirname, 'host.js'), 'utf8');

    // Runs host.js against a minimal page: the frame records what is done to it.
    function loadHost() {
        const calls = [];
        const listeners = {};
        const element = (id) => ({
            id: id,
            addEventListener() {},
            contains: () => false,
            focus: () => calls.push(['focus', id]),
            getAttribute: (name) => (name === 'src' ? '/jci/gui/index.html' : null),
            setAttribute: (name, value) => calls.push(['setAttribute', id, name, value])
        });
        const elements = {
            device: element('device'),
            stage: element('stage'),
            gui: element('gui')
        };
        const document = {
            readyState: 'complete',
            activeElement: null,
            getElementById: (id) => elements[id] || null,
            addEventListener: (name, listener) => {
                listeners[name] = listener;
            }
        };
        vm.runInNewContext(source, { document, window: { addEventListener() {} } });
        return { calls, listeners };
    }

    it('loads the GUI page into the frame again when the panel announces a restart', () => {
        const { calls, listeners } = loadHost();
        assert.equal(typeof listeners['emulator:restart'], 'function');
        calls.length = 0;
        listeners['emulator:restart']();
        assert.deepEqual(calls, [['setAttribute', 'gui', 'src', '/jci/gui/index.html']]);
    });

    it('listens to the event the panel script sends', () => {
        const panel = fs.readFileSync(path.join(__dirname, 'panel', 'panel.js'), 'utf8');
        assert.match(panel, /new CustomEvent\('emulator:restart'\)/);
        assert.match(source, /addEventListener\('emulator:restart'/);
    });
});
