const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
const fragment = read('panel.html');
const script = read('panel.js');
const css = read('panel.css');

const tags = (name) => [...fragment.matchAll(new RegExp('<' + name + '\\b([^>]*)>', 'g'))];
const attr = (source, name) => {
    const match = new RegExp('\\b' + name + '="([^"]*)"').exec(source);
    return match ? match[1] : null;
};
const ids = [...fragment.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);

test('the fragment is a fragment with unique ids', () => {
    assert.doesNotMatch(fragment, /<html|<body|<head>/i);
    assert.equal(new Set(ids).size, ids.length);
});

test('every id the panel script binds exists in the fragment', () => {
    const bound = [
        ...script.matchAll(/byId\('([\w-]+)'\)/g),
        ...script.matchAll(/\b(?:id|out|line): '([\w-]+)'/g)
    ]
        .map((match) => match[1])
        // The mount point belongs to the host page, not to the fragment.
        .filter((id) => id !== 'panel');
    assert.ok(bound.length >= 20, 'found ' + bound.length + ' bound ids');
    for (const id of bound) {
        assert.ok(ids.includes(id), 'missing id ' + id);
    }
});

test('every input and select has a label', () => {
    const controls = [...tags('input'), ...tags('select')];
    assert.ok(controls.length >= 11);
    for (const control of controls) {
        const id = attr(control[1], 'id');
        assert.ok(id, 'control without id: ' + control[0]);
        const wrapped = new RegExp('<label[^>]*\\bfor="' + id + '"').test(fragment);
        assert.ok(wrapped, 'no label for ' + id);
    }
});

test('every label points at an existing control', () => {
    for (const label of tags('label')) {
        assert.ok(ids.includes(attr(label[1], 'for')), 'label ' + label[0]);
    }
});

test('every fieldset has a legend', () => {
    const sections = fragment.split('<fieldset').slice(1);
    assert.equal(sections.length, 5);
    for (const section of sections) {
        assert.match(section, /<legend>[^<]+<\/legend>/);
    }
});

test('there is no inline style and no outside switch', () => {
    assert.doesNotMatch(fragment, /\sstyle=/i);
    assert.doesNotMatch(fragment + script + css, /outside|showOutside|localStorage/i);
});

test('status lines are live regions and sliders have a value output', () => {
    const link = tags('p').find((match) => attr(match[1], 'id') === 'p-link');
    assert.equal(attr(link[1], 'role'), 'status');
    for (const id of ['p-temp-status', 'p-disc-status', 'p-usb-a-line', 'p-usb-b-line']) {
        const tag = tags('p').find((match) => attr(match[1], 'id') === id);
        assert.ok(tag, id);
        assert.equal(attr(tag[1], 'aria-live'), 'polite');
    }
    assert.match(fragment, /<output id="p-phone-signal-out"/);
    assert.match(fragment, /<output id="p-phone-battery-out"/);
});

test('the script never reaches into the GUI frame', () => {
    assert.doesNotMatch(
        script,
        /window\.parent|\bframes\b|contentWindow|contentDocument|getElementById\('gui'\)/
    );
});

test('every css rule is scoped under #panel', () => {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...stripped.matchAll(/(^|\})\s*([^{}]+)\{/g)].map((match) => match[2]);
    assert.ok(selectors.length > 10);
    for (const group of selectors) {
        for (const selector of group.split(',')) {
            assert.match(selector.trim(), /^#panel\b/, selector);
        }
    }
});
