// Pure helpers of the emulator panel: text lines, message building and the reconnect backoff.
// No DOM access here, so the same file runs in the browser (window.PanelHelpers) and in node tests.
(function () {
    'use strict';

    var BACKOFF_START_MS = 500;
    var BACKOFF_MAX_MS = 5000;

    // What the CD drive reports while it works (the unit's operation status), in words.
    var DRIVE_STATUS = {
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
    var DISC_LABEL = { none: 'No disc', audioCd: 'Audio CD', dataCd: 'MP3 CD' };

    // Message types the panel sends and the shape of their value.
    var NUMBER_MESSAGES = ['setTemperature', 'setPhoneSignal', 'setPhoneBattery'];
    var BOOLEAN_MESSAGES = ['setPhoneConnected', 'setPhoneCharging', 'setAuxPlugged'];

    function discLabel(choice) {
        return DISC_LABEL[choice] || '';
    }

    // The line under the CD drive choices: what the unit does about the wanted disc.
    function driveLine(state) {
        if (!state.fitted) {
            return 'No CD drive in this vehicle profile';
        }
        if (state.operationStatus === 'NoStatus' && state.ready) {
            // The unit is up and the drive is empty: it reports no status until a disc comes.
            return state.target === state.disc ? 'Drive: no disc' : 'Drive: changing disc';
        }
        var status = DRIVE_STATUS[state.operationStatus] || '';
        if (state.target !== state.disc) {
            return 'Drive: ' + status + '; changing to ' + discLabel(state.target).toLowerCase();
        }
        return 'Drive: ' + status;
    }

    // One USB socket: what sits in it and whether it is the playing or the paused source.
    // `selected` says whether this socket is the current entertainment source.
    function usbLine(socketState, selected, playing) {
        var text = socketState.plugged ? 'Stick: ' + socketState.deviceName : 'Socket: empty';
        if (selected) {
            text += playing ? ' (playing)' : ' (source, paused)';
        }
        return text;
    }

    function temperatureNote(state) {
        return (
            'Warning from ' +
            state.warnAtC +
            ' °C, ends below ' +
            state.clearAtC +
            ' °C. The unit checks the sensor every ' +
            state.pollIntervalMs / 1000 +
            ' s.'
        );
    }

    function percentOf(value, min, span) {
        if (!(span > 0)) {
            return 0;
        }
        return Math.min(100, Math.max(0, ((value - min) / span) * 100));
    }

    // Threshold marks under the temperature slider, in slider order.
    function markPositions(state) {
        var span = state.maxC - state.minC;
        return [
            { kind: 'min', value: state.minC, percent: 0 },
            {
                kind: 'clear',
                value: state.clearAtC,
                percent: percentOf(state.clearAtC, state.minC, span)
            },
            {
                kind: 'warn',
                value: state.warnAtC,
                percent: percentOf(state.warnAtC, state.minC, span)
            },
            { kind: 'max', value: state.maxC, percent: 100 }
        ];
    }

    function levelText(label, value) {
        return label + ': ' + value;
    }

    // The exact messages the control socket understands (server/mmui/controlPanel.js).
    // Returns null for a type the server does not know.
    function buildMessage(type, payload) {
        var data = payload || {};
        if (NUMBER_MESSAGES.indexOf(type) !== -1) {
            return { type: type, value: Number(data.value) };
        }
        if (BOOLEAN_MESSAGES.indexOf(type) !== -1) {
            return { type: type, value: Boolean(data.value) };
        }
        if (type === 'setDisc') {
            return { type: type, value: String(data.value) };
        }
        if (type === 'setUsbPlugged') {
            return { type: type, socket: String(data.socket), value: Boolean(data.value) };
        }
        return null;
    }

    // Reconnect delay: 500 ms first, doubling, capped at 5000 ms.
    function nextBackoff(previous) {
        if (!(previous >= BACKOFF_START_MS)) {
            return BACKOFF_START_MS;
        }
        return Math.min(previous * 2, BACKOFF_MAX_MS);
    }

    var api = {
        BACKOFF_START_MS: BACKOFF_START_MS,
        BACKOFF_MAX_MS: BACKOFF_MAX_MS,
        DRIVE_STATUS: DRIVE_STATUS,
        driveLine: driveLine,
        usbLine: usbLine,
        temperatureNote: temperatureNote,
        markPositions: markPositions,
        levelText: levelText,
        buildMessage: buildMessage,
        nextBackoff: nextBackoff,
        discLabel: discLabel
    };

    if (typeof window !== 'undefined') {
        window.PanelHelpers = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
