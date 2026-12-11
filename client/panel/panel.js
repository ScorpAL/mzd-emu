// Emulator panel: loads its HTML fragment into aside#panel and talks to the emulator server over the
// control websocket (the port comes from /emulator/runtime.json). The panel never reaches into the
// GUI frame; it only reports what the server tells it and asks the server to change things.
// State always comes back from the server: a click only sends a request.
(function () {
    'use strict';

    var helpers = window.PanelHelpers;
    var SEND_THROTTLE_MS = 80;
    var LINK_TEXT = {
        connecting: 'Connecting...',
        open: 'Connected to the emulator',
        retrying: 'Emulator not connected, retrying...'
    };

    var client = null;
    var ui = null;
    var sendTimer = null;
    var marksKey = '';

    function byId(id) {
        return document.getElementById(id);
    }

    function bind() {
        return {
            fieldsets: document.querySelectorAll('#panel fieldset'),
            tempValue: byId('p-temp-value'),
            tempSlider: byId('p-temp-slider'),
            tempMarks: byId('p-temp-marks'),
            tempStatus: byId('p-temp-status'),
            tempNote: byId('p-temp-note'),
            discStatus: byId('p-disc-status'),
            link: byId('p-link'),
            // Checkboxes of the Phone and AUX sections: message type and key in "mediaInputs".
            switches: [
                { id: 'p-phone-connected', key: 'phoneConnected', type: 'setPhoneConnected' },
                { id: 'p-phone-charging', key: 'phoneCharging', type: 'setPhoneCharging' },
                { id: 'p-aux-plugged', key: 'auxPlugged', type: 'setAuxPlugged' }
            ].map(function (entry) {
                entry.box = byId(entry.id);
                return entry;
            }),
            levels: [
                {
                    id: 'p-phone-signal',
                    out: 'p-phone-signal-out',
                    key: 'phoneSignal',
                    type: 'setPhoneSignal',
                    label: 'Phone signal'
                },
                {
                    id: 'p-phone-battery',
                    out: 'p-phone-battery-out',
                    key: 'phoneBattery',
                    type: 'setPhoneBattery',
                    label: 'Phone battery'
                }
            ].map(function (entry) {
                entry.slider = byId(entry.id);
                entry.output = byId(entry.out);
                return entry;
            }),
            discs: [
                { id: 'p-disc-none', choice: 'none' },
                { id: 'p-disc-audioCd', choice: 'audioCd' },
                { id: 'p-disc-dataCd', choice: 'dataCd' }
            ].map(function (entry) {
                entry.radio = byId(entry.id);
                return entry;
            }),
            usb: [
                { id: 'p-usb-a', line: 'p-usb-a-line', socket: 'A' },
                { id: 'p-usb-b', line: 'p-usb-b-line', socket: 'B' }
            ].map(function (entry) {
                entry.box = byId(entry.id);
                entry.lineNode = byId(entry.line);
                return entry;
            })
        };
    }

    function send(type, payload) {
        var message = helpers.buildMessage(type, payload);
        return message ? client.send(message) : false;
    }

    function isFocused(node) {
        return document.activeElement === node;
    }

    // Temperature -------------------------------------------------------------------------------

    function renderMarks(state) {
        var key = [state.minC, state.maxC, state.clearAtC, state.warnAtC].join(',');
        if (key === marksKey) {
            return;
        }
        marksKey = key;
        ui.tempMarks.textContent = '';
        helpers.markPositions(state).forEach(function (mark) {
            var node = document.createElement('div');
            node.className = 'p-mark p-mark-' + mark.kind;
            node.style.setProperty('--p-pos', mark.percent + '%');
            node.textContent = mark.value;
            ui.tempMarks.appendChild(node);
        });
    }

    function renderTemperature(state) {
        ui.tempSlider.min = state.minC;
        ui.tempSlider.max = state.maxC;
        ui.tempSlider.disabled = false;
        if (!isFocused(ui.tempSlider)) {
            ui.tempSlider.value = state.temperatureC;
        }
        ui.tempValue.textContent = state.temperatureC + ' °C';
        renderMarks(state);
        ui.tempStatus.textContent = state.over ? 'Over-temperature: ON' : 'Over-temperature: off';
        ui.tempStatus.classList.toggle('p-status-on', Boolean(state.over));
        ui.tempStatus.classList.toggle('p-status-off', !state.over);
        ui.tempNote.textContent = helpers.temperatureNote(state);
    }

    function onTemperatureInput() {
        ui.tempValue.textContent = Number(ui.tempSlider.value) + ' °C';
        if (sendTimer) {
            return;
        }
        // The trailing value wins: the timer reads the slider when it fires.
        sendTimer = setTimeout(function () {
            sendTimer = null;
            send('setTemperature', { value: ui.tempSlider.value });
        }, SEND_THROTTLE_MS);
    }

    // Phone and AUX ------------------------------------------------------------------------------

    function renderMediaInputs(state) {
        ui.switches.forEach(function (entry) {
            entry.box.checked = Boolean(state[entry.key]);
            entry.box.disabled = false;
        });
        ui.levels.forEach(function (entry) {
            if (!isFocused(entry.slider)) {
                entry.slider.value = state[entry.key];
            }
            entry.slider.disabled = false;
            showLevel(entry, state[entry.key]);
        });
    }

    function showLevel(entry, value) {
        entry.output.textContent = value;
        entry.slider.setAttribute('aria-valuetext', helpers.levelText(entry.label, value));
    }

    // CD drive and USB --------------------------------------------------------------------------

    function renderDiscDrive(state) {
        ui.discs.forEach(function (entry) {
            entry.radio.checked = state.target === entry.choice;
            entry.radio.disabled = !state.fitted;
        });
        ui.discStatus.textContent = helpers.driveLine(state);
    }

    function renderUsbSockets(state) {
        ui.usb.forEach(function (entry) {
            var current = state.sockets[entry.socket];
            entry.box.checked = current.plugged;
            entry.box.disabled = false;
            entry.lineNode.textContent = helpers.usbLine(
                current,
                state.selected === entry.socket,
                state.playing
            );
        });
    }

    // Socket ------------------------------------------------------------------------------------

    var RENDERERS = {
        temperature: renderTemperature,
        mediaInputs: renderMediaInputs,
        discDrive: renderDiscDrive,
        usbSockets: renderUsbSockets
    };

    // The head unit restarts (a factory reset): the host page, not the panel, reloads the GUI frame.
    // The panel only announces it in the page, so it still never reaches into the frame.
    function announceRestart() {
        document.dispatchEvent(new CustomEvent('emulator:restart'));
    }

    function onMessage(message) {
        if (message.type === 'restart') {
            announceRestart();
            return;
        }
        var render = Object.prototype.hasOwnProperty.call(RENDERERS, message.type)
            ? RENDERERS[message.type]
            : null;
        if (render && message.state) {
            render(message.state);
        }
    }

    function onStatus(status) {
        ui.link.textContent = LINK_TEXT[status] || '';
        // Nothing can be changed while the emulator is away; the server pushes the state again on connect.
        Array.prototype.forEach.call(ui.fieldsets, function (fieldset) {
            fieldset.disabled = status !== 'open';
        });
    }

    function bindControls() {
        ui.tempSlider.addEventListener('input', onTemperatureInput);
        ui.switches.forEach(function (entry) {
            entry.box.addEventListener('change', function () {
                send(entry.type, { value: entry.box.checked });
            });
        });
        ui.levels.forEach(function (entry) {
            entry.slider.addEventListener('input', function () {
                showLevel(entry, entry.slider.value);
                send(entry.type, { value: entry.slider.value });
            });
        });
        ui.discs.forEach(function (entry) {
            entry.radio.addEventListener('change', function () {
                if (entry.radio.checked) {
                    send('setDisc', { value: entry.choice });
                }
            });
        });
        ui.usb.forEach(function (entry) {
            entry.box.addEventListener('change', function () {
                send('setUsbPlugged', { socket: entry.socket, value: entry.box.checked });
            });
        });
    }

    function start(runtime) {
        client = window.PanelSocket.createSocketClient({
            url: 'ws://' + location.hostname + ':' + runtime.controlPort,
            onMessage: onMessage,
            onStatus: onStatus
        });
        client.connect();
    }

    function readJson(response) {
        if (!response.ok) {
            throw new Error('HTTP ' + response.status);
        }
        return response.json();
    }

    function init() {
        var mount = byId('panel');
        if (!mount) {
            console.error('Emulator panel: aside#panel is missing in the page');
            return;
        }
        fetch('/emulator/panel/panel.html')
            .then(function (response) {
                if (!response.ok) {
                    throw new Error('HTTP ' + response.status);
                }
                return response.text();
            })
            .then(function (html) {
                mount.innerHTML = html;
                ui = bind();
                bindControls();
                loadRuntime(0);
            })
            .catch(function (error) {
                console.error('Emulator panel: cannot load the panel', error);
                mount.textContent = 'The emulator panel could not be loaded.';
            });
    }

    // The port is the server's setting, read from the same file the servers use; retried until it answers.
    function loadRuntime(previousDelay) {
        fetch('/emulator/runtime.json')
            .then(readJson)
            .then(start)
            .catch(function (error) {
                console.error('Emulator panel: cannot read the runtime settings', error);
                ui.link.textContent = LINK_TEXT.retrying;
                var delay = helpers.nextBackoff(previousDelay);
                setTimeout(function () {
                    loadRuntime(delay);
                }, delay);
            });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
