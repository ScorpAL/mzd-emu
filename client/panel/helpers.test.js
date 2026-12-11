const test = require('node:test');
const assert = require('node:assert/strict');
const helpers = require('./helpers.js');

const drive = (over) => ({
    fitted: true,
    disc: 'none',
    target: 'none',
    ready: true,
    operationStatus: 'NoStatus',
    ...over
});

test('driveLine says there is no drive when none is fitted', () => {
    assert.equal(
        helpers.driveLine(drive({ fitted: false })),
        'No CD drive in this vehicle profile'
    );
});

test('driveLine of an idle empty drive and of a change before any status', () => {
    assert.equal(helpers.driveLine(drive()), 'Drive: no disc');
    assert.equal(helpers.driveLine(drive({ target: 'audioCd' })), 'Drive: changing disc');
});

test('driveLine covers every drive status', () => {
    const expected = {
        NoStatus: 'starting',
        EjectingDisc: 'ejecting the disc',
        DiscEjected: 'no disc',
        LoadingDisc: 'loading the disc',
        ReadingDisc: 'reading the disc',
        Standby: 'ready',
        Playing: 'playing',
        Paused: 'paused',
        Rewind: 'playing',
        FastForward: 'playing',
        TrackChanged: 'playing',
        FolderChanged: 'playing',
        Scanning: 'playing'
    };
    assert.deepEqual(Object.keys(helpers.DRIVE_STATUS).sort(), Object.keys(expected).sort());
    for (const [status, words] of Object.entries(expected)) {
        const state = drive({
            operationStatus: status,
            ready: false,
            disc: 'audioCd',
            target: 'audioCd'
        });
        assert.equal(helpers.driveLine(state), 'Drive: ' + words);
    }
});

test('driveLine names the disc being changed to', () => {
    const state = drive({
        operationStatus: 'EjectingDisc',
        disc: 'audioCd',
        target: 'dataCd'
    });
    assert.equal(helpers.driveLine(state), 'Drive: ejecting the disc; changing to mp3 cd');
    assert.equal(helpers.driveLine(drive({ operationStatus: 'Mystery', ready: false })), 'Drive: ');
});

test('discLabel', () => {
    assert.equal(helpers.discLabel('none'), 'No disc');
    assert.equal(helpers.discLabel('audioCd'), 'Audio CD');
    assert.equal(helpers.discLabel('dataCd'), 'MP3 CD');
    assert.equal(helpers.discLabel('other'), '');
});

test('usbLine for an empty socket, a stick, and the selected source', () => {
    const stick = { plugged: true, deviceName: 'Stick One' };
    const empty = { plugged: false, deviceName: 'Stick One' };
    assert.equal(helpers.usbLine(empty, false, false), 'Socket: empty');
    assert.equal(helpers.usbLine(stick, false, true), 'Stick: Stick One');
    assert.equal(helpers.usbLine(stick, true, true), 'Stick: Stick One (playing)');
    assert.equal(helpers.usbLine(stick, true, false), 'Stick: Stick One (source, paused)');
    assert.equal(helpers.usbLine(empty, true, false), 'Socket: empty (source, paused)');
});

test('temperatureNote', () => {
    const state = { warnAtC: 85, clearAtC: 80, pollIntervalMs: 2500 };
    assert.equal(
        helpers.temperatureNote(state),
        'Warning from 85 °C, ends below 80 °C. The unit checks the sensor every 2.5 s.'
    );
});

test('markPositions places the thresholds in percent', () => {
    const marks = helpers.markPositions({ minC: 0, maxC: 100, clearAtC: 25, warnAtC: 50 });
    assert.deepEqual(marks, [
        { kind: 'min', value: 0, percent: 0 },
        { kind: 'clear', value: 25, percent: 25 },
        { kind: 'warn', value: 50, percent: 50 },
        { kind: 'max', value: 100, percent: 100 }
    ]);
});

test('markPositions copes with an offset range and a zero span', () => {
    const offset = helpers.markPositions({ minC: -20, maxC: 80, clearAtC: 30, warnAtC: 60 });
    assert.equal(offset[1].percent, 50);
    assert.equal(offset[2].percent, 80);
    const flat = helpers.markPositions({ minC: 5, maxC: 5, clearAtC: 5, warnAtC: 5 });
    assert.deepEqual(
        flat.map((mark) => mark.percent),
        [0, 0, 0, 100]
    );
});

test('levelText', () => {
    assert.equal(helpers.levelText('Phone signal', 3), 'Phone signal: 3');
    assert.equal(helpers.levelText('Phone battery', '-'), 'Phone battery: -');
});

test('buildMessage makes the exact control messages', () => {
    assert.deepEqual(helpers.buildMessage('setTemperature', { value: '42' }), {
        type: 'setTemperature',
        value: 42
    });
    assert.deepEqual(helpers.buildMessage('setPhoneSignal', { value: '5' }), {
        type: 'setPhoneSignal',
        value: 5
    });
    assert.deepEqual(helpers.buildMessage('setPhoneBattery', { value: 0 }), {
        type: 'setPhoneBattery',
        value: 0
    });
    for (const type of ['setPhoneConnected', 'setPhoneCharging', 'setAuxPlugged']) {
        assert.deepEqual(helpers.buildMessage(type, { value: true }), { type, value: true });
        assert.deepEqual(helpers.buildMessage(type, { value: false }), { type, value: false });
    }
    assert.deepEqual(helpers.buildMessage('setDisc', { value: 'audioCd' }), {
        type: 'setDisc',
        value: 'audioCd'
    });
    assert.deepEqual(helpers.buildMessage('setUsbPlugged', { socket: 'B', value: true }), {
        type: 'setUsbPlugged',
        socket: 'B',
        value: true
    });
});

test('buildMessage refuses an unknown type', () => {
    assert.equal(helpers.buildMessage('setSomething', { value: 1 }), null);
    assert.equal(helpers.buildMessage('__proto__', {}), null);
});

test('nextBackoff doubles from 500 ms up to 5000 ms', () => {
    const seen = [];
    let delay;
    for (let i = 0; i < 6; i++) {
        delay = helpers.nextBackoff(delay);
        seen.push(delay);
    }
    assert.deepEqual(seen, [500, 1000, 2000, 4000, 5000, 5000]);
    assert.equal(helpers.nextBackoff(0), 500);
    assert.equal(helpers.nextBackoff(NaN), 500);
});
