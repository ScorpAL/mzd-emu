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

describe('host.js display panel', () => {
    const vm = require('node:vm');
    const display = require('./display.js');
    const source = fs.readFileSync(path.join(__dirname, 'host.js'), 'utf8');

    function loadHost(saved) {
        const listeners = {};
        const stored = { 'mzd-emu-display-panel': saved };
        const element = (id) => ({
            id: id,
            style: {},
            options: [],
            value: '',
            addEventListener(name, listener) {
                listeners[id + ':' + name] = listener;
            },
            appendChild(option) {
                this.options.push(option);
            },
            contains: (target) => Boolean(target && target.inside === id),
            focused: 0,
            focus() {
                this.focused += 1;
            },
            getAttribute: () => null,
            setAttribute() {}
        });
        const elements = {};
        for (const id of [
            'device',
            'stage',
            'gui',
            'screen-box',
            'display-choice',
            'display-panel'
        ]) {
            elements[id] = element(id);
        }
        const document = {
            readyState: 'complete',
            activeElement: null,
            getElementById: (id) => elements[id] || null,
            createElement: () => ({}),
            addEventListener() {}
        };
        const window = {
            DisplayPanels: display,
            addEventListener() {},
            localStorage: {
                getItem: (key) => (key in stored ? stored[key] : null),
                setItem: (key, value) => {
                    stored[key] = value;
                }
            }
        };
        vm.runInNewContext(source, { document, window, setTimeout });
        return { elements, listeners, stored };
    }

    it('lists every panel and starts with square pixels', () => {
        const { elements } = loadHost(undefined);
        assert.deepEqual(
            elements['display-panel'].options.map((option) => option.value),
            display.PANELS.map((panel) => panel.id)
        );
        assert.equal(elements['display-panel'].value, display.DEFAULT_PANEL);
        assert.equal(elements['screen-box'].style.width, '800px');
        assert.equal(elements.gui.style.transform, '');
    });

    it('restores the saved panel and widens only the frame element', () => {
        const { elements } = loadHost('factory-8');
        assert.equal(elements['display-panel'].value, 'factory-8');
        assert.equal(elements['screen-box'].style.width, '850px');
        assert.equal(elements['screen-box'].style.height, '480px');
        assert.equal(elements.gui.style.transform, 'scale(1.0625, 1)');
    });

    it('applies and saves a new choice', () => {
        const { elements, listeners, stored } = loadHost('factory-8');
        elements['display-panel'].value = 'aftermarket-wide';
        listeners['display-panel:change']();
        assert.equal(elements['screen-box'].style.width, '1920px');
        assert.equal(elements['screen-box'].style.height, '720px');
        assert.equal(elements.gui.style.transform, 'scale(2.4, 1.5)');
        assert.equal(stored['mzd-emu-display-panel'], 'aftermarket-wide');
        elements['display-panel'].value = 'square';
        listeners['display-panel:change']();
        assert.equal(elements.gui.style.transform, '');
    });

    it('leaves the focus on the display choice while it is being used', () => {
        const { elements, listeners } = loadHost(undefined);
        const before = elements.gui.focused;
        listeners['device:pointerdown']({ target: { inside: 'display-choice' } });
        assert.equal(elements.gui.focused, before);
        listeners['device:pointerdown']({ target: {} });
        assert.equal(elements.gui.focused, before + 1);
    });
});
