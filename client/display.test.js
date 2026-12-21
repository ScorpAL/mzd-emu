const test = require('node:test');
const assert = require('node:assert/strict');
const display = require('./display.js');

test('the default panel shows the picture pixel for pixel', () => {
    assert.deepEqual(display.shownSize(display.DEFAULT_PANEL), { width: 800, height: 480 });
    assert.deepEqual(display.scale(display.DEFAULT_PANEL), { x: 1, y: 1 });
});

test('a factory panel draws the 480 lines at its own aspect ratio', () => {
    assert.deepEqual(display.shownSize('factory-7'), { width: 870, height: 480 });
    assert.deepEqual(display.shownSize('factory-8'), { width: 850, height: 480 });
    assert.deepEqual(display.scale('factory-8'), { x: 1.0625, y: 1 });
});

test('an aftermarket panel scales the picture up to its own pixels', () => {
    assert.deepEqual(display.shownSize('aftermarket-wide'), { width: 1920, height: 720 });
    assert.deepEqual(display.scale('aftermarket-wide'), { x: 2.4, y: 1.5 });
});

test('panel ids are unique and every panel has a label', () => {
    const ids = display.PANELS.map((panel) => panel.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes(display.DEFAULT_PANEL));
    for (const panel of display.PANELS) assert.ok(panel.label, panel.id);
});

test('an unknown or missing saved panel falls back to the default', () => {
    assert.equal(display.panelId('factory-8'), 'factory-8');
    assert.equal(display.panelId('cinema'), display.DEFAULT_PANEL);
    assert.equal(display.panelId(null), display.DEFAULT_PANEL);
    assert.deepEqual(display.shownSize('cinema'), { width: 800, height: 480 });
});
