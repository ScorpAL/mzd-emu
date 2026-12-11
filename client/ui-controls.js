// Emulator-only controls shown next to the 800x480 head unit screen.
//
// Nothing here exists on the car and nothing is injected into the firmware GUI from jci/:
// the panel talks to the emulator server over its own WebSocket (controlPort), and the server
// then behaves like the car's services would (see mmui/temperatureService.js).
(function () {
    'use strict';

    // The head unit screen is a fixed 800x480 block in the corner (ui-wayland.js), so the
    // panel takes the free space on its right.
    var PANEL_LEFT = 830;
    var SEND_THROTTLE_MS = 80;
    var RECONNECT_MS = 2000;

    var socket = null;
    var state = null;
    var sendTimer = null;
    var ui = {};

    function el(tag, css, text) {
        var node = document.createElement(tag);
        if (css) {
            node.style.cssText = css;
        }
        if (text) {
            node.textContent = text;
        }
        return node;
    }

    // Whether to show what lies outside the 800x480 screen (the head unit cuts it off).
    var OUTSIDE_CLASS = 'emulator-show-outside';
    var OUTSIDE_KEY = 'emulator.showOutside';

    function buildOutsideSwitch() {
        var row = el('label', 'display:block;margin-top:14px;font-size:13px;cursor:default;');
        var box = el('input', 'margin:0 6px 0 0;vertical-align:middle;');
        box.type = 'checkbox';
        box.checked = localStorage.getItem(OUTSIDE_KEY) === '1';
        function apply() {
            document.documentElement.classList.toggle(OUTSIDE_CLASS, box.checked);
            localStorage.setItem(OUTSIDE_KEY, box.checked ? '1' : '0');
        }
        box.addEventListener('change', apply);
        apply();
        row.appendChild(box);
        row.appendChild(document.createTextNode('Show what lies outside the screen'));
        row.appendChild(
            el(
                'div',
                'color:#777;font-size:11px;margin:2px 0 0 20px;',
                'Dimmed; the head unit cuts it off.'
            )
        );
        return row;
    }

    // One checkbox of a fake input of the entertainment sources. Its state comes from the server
    // (the message "mediaInputs"); a click only asks the server to change it.
    function buildInputSwitch(key, messageType, label) {
        var row = el('label', 'display:block;margin-top:8px;font-size:13px;cursor:default;');
        var box = el('input', 'margin:0 6px 0 0;vertical-align:middle;');
        box.type = 'checkbox';
        box.disabled = true;
        box.addEventListener('change', function () {
            if (socket && socket.readyState === 1) {
                socket.send(JSON.stringify({ type: messageType, value: box.checked }));
            }
        });
        row.appendChild(box);
        row.appendChild(document.createTextNode(label));
        ui.inputs[key] = box;
        return row;
    }

    // The CD drive: what disc is in it. The user's choice is the disc wanted; the line under it says what the
    // unit does about it (the cycles take seconds, like the real unit). The server holds the state (the
    // message "discDrive"); a click only asks the server to change it.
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

    function buildDiscDrive() {
        var box = el('div', 'margin-top:14px;');
        box.appendChild(el('div', '', 'CD drive'));
        ui.drive = {
            box: box,
            radios: {},
            line: el('div', 'margin-top:4px;font-size:12px;color:#666;', '')
        };
        ['none', 'audioCd', 'dataCd'].forEach(function (choice) {
            var row = el('label', 'display:block;margin-top:6px;font-size:13px;cursor:default;');
            var radio = el('input', 'margin:0 6px 0 0;vertical-align:middle;');
            radio.type = 'radio';
            radio.name = 'disc';
            radio.value = choice;
            radio.disabled = true;
            radio.addEventListener('change', function () {
                if (radio.checked && socket && socket.readyState === 1) {
                    socket.send(JSON.stringify({ type: 'setDisc', value: choice }));
                }
            });
            row.appendChild(radio);
            row.appendChild(document.createTextNode(DISC_LABEL[choice]));
            box.appendChild(row);
            ui.drive.radios[choice] = radio;
        });
        box.appendChild(ui.drive.line);
        return box;
    }

    function renderDiscDrive(state) {
        Object.keys(ui.drive.radios).forEach(function (choice) {
            var radio = ui.drive.radios[choice];
            radio.checked = state.target === choice;
            radio.disabled = !state.fitted;
        });
        if (!state.fitted) {
            ui.drive.line.textContent = 'No CD drive in this vehicle profile';
        } else if (state.operationStatus === 'NoStatus' && state.ready) {
            // The unit is up and the drive is empty: it reports no status until a disc comes.
            ui.drive.line.textContent =
                state.target === state.disc ? 'Drive: no disc' : 'Drive: changing disc';
        } else if (state.target !== state.disc) {
            ui.drive.line.textContent =
                'Drive: ' +
                (DRIVE_STATUS[state.operationStatus] || '') +
                '; changing to ' +
                DISC_LABEL[state.target].toLowerCase();
        } else {
            ui.drive.line.textContent = 'Drive: ' + (DRIVE_STATUS[state.operationStatus] || '');
        }
    }

    // The USB sockets: each holds one fixed fake stick; a checkbox plugs it in or pulls it out. The server
    // holds the state (the message "usbSockets"); a click only asks the server to change it.
    function buildUsbSockets() {
        var box = el('div', 'margin-top:14px;');
        box.appendChild(el('div', '', 'USB sockets'));
        ui.usb = { box: box, sockets: {} };
        ['A', 'B'].forEach(function (socketId) {
            var row = el('label', 'display:block;margin-top:6px;font-size:13px;cursor:default;');
            var check = el('input', 'margin:0 6px 0 0;vertical-align:middle;');
            check.type = 'checkbox';
            check.addEventListener('change', function () {
                if (socket && socket.readyState === 1) {
                    socket.send(
                        JSON.stringify({
                            type: 'setUsbPlugged',
                            socket: socketId,
                            value: check.checked
                        })
                    );
                }
            });
            row.appendChild(check);
            var text = document.createTextNode('USB ' + socketId);
            row.appendChild(text);
            var line = el('div', 'margin-top:2px;font-size:12px;color:#666;', '');
            ui.usb.sockets[socketId] = { check: check, text: text, line: line };
            box.appendChild(row);
            box.appendChild(line);
        });
        return box;
    }

    function renderUsbSockets(state) {
        Object.keys(ui.usb.sockets).forEach(function (socketId) {
            var entry = ui.usb.sockets[socketId];
            var current = state.sockets[socketId];
            entry.check.checked = current.plugged;
            var text = current.plugged ? 'Stick: ' + current.deviceName : 'Socket: empty';
            if (state.selected === socketId) {
                text += state.playing ? ' (playing)' : ' (source, paused)';
            }
            entry.line.textContent = text;
        });
    }

    // What the Aha application on the phone answers when the head unit connects (analysis 29). The server holds the
    // state (the message "ahaService"); a choice only asks the server to change it.
    function buildAhaService() {
        var box = el('div', 'margin-top:14px;');
        box.appendChild(el('div', '', 'Aha on the phone'));
        var select = el('select', 'width:100%;margin-top:4px;font-size:13px;');
        select.disabled = true;
        select.addEventListener('change', function () {
            if (socket && socket.readyState === 1) {
                socket.send(JSON.stringify({ type: 'setAhaService', value: select.value }));
            }
        });
        box.appendChild(select);
        ui.aha = { select: select };
        return box;
    }

    function renderAhaService(state) {
        var select = ui.aha.select;
        if (select.options.length !== state.choices.length) {
            select.textContent = '';
            state.choices.forEach(function (choice) {
                var option = document.createElement('option');
                option.value = choice.id;
                option.textContent = choice.label;
                select.appendChild(option);
            });
        }
        select.value = state.state;
        select.disabled = false;
    }

    // A 0 to max slider of the phone's status bar icons; the server holds the value.
    function buildLevelSlider(key, messageType, label, max) {
        var row = el('div', 'margin-top:8px;font-size:13px;');
        var text = el('span', '', label + ': -');
        var slider = el('input', 'width:100%;margin:0;');
        slider.type = 'range';
        slider.min = '0';
        slider.max = String(max);
        slider.step = '1';
        slider.disabled = true;
        slider.addEventListener('input', function () {
            text.textContent = label + ': ' + slider.value;
            if (socket && socket.readyState === 1) {
                socket.send(JSON.stringify({ type: messageType, value: Number(slider.value) }));
            }
        });
        row.appendChild(text);
        row.appendChild(slider);
        ui.levels[key] = { slider: slider, text: text, label: label };
        return row;
    }

    function buildPanel() {
        var panel = el(
            'div',
            'position:fixed;top:0;left:' +
                PANEL_LEFT +
                'px;width:300px;padding:14px 16px;box-sizing:border-box;' +
                'font:14px/1.4 sans-serif;color:#222;background:#fff;' +
                'border-left:1px solid #ccc;min-height:480px;z-index:2147483647;'
        );
        // ui-polyfills.html keeps the normal arrow cursor on this id.
        panel.id = 'emulator-controls';
        panel.appendChild(el('div', 'font-weight:bold;font-size:16px;', 'Emulator controls'));
        panel.appendChild(
            el('div', 'color:#777;font-size:12px;margin-bottom:14px;', 'Not part of the head unit')
        );

        panel.appendChild(el('div', '', 'Display temperature'));
        ui.value = el('div', 'font-size:28px;font-weight:bold;margin:4px 0;', '-- °C');
        panel.appendChild(ui.value);

        ui.slider = el('input', 'width:100%;margin:0;');
        ui.slider.type = 'range';
        ui.slider.step = '1';
        ui.slider.addEventListener('input', onSlide);
        panel.appendChild(ui.slider);

        // Threshold marks under the slider.
        ui.marks = el('div', 'position:relative;height:30px;font-size:11px;color:#777;');
        panel.appendChild(ui.marks);

        ui.status = el('div', 'margin-top:8px;font-weight:bold;', '');
        panel.appendChild(ui.status);
        ui.note = el('div', 'margin-top:6px;color:#666;font-size:12px;', '');
        panel.appendChild(ui.note);
        panel.appendChild(el('div', 'margin-top:14px;', 'Entertainment inputs'));
        ui.inputs = {};
        panel.appendChild(
            buildInputSwitch('phoneConnected', 'setPhoneConnected', 'Phone connected')
        );
        ui.levels = {};
        panel.appendChild(buildLevelSlider('phoneSignal', 'setPhoneSignal', 'Phone signal', 5));
        panel.appendChild(buildLevelSlider('phoneBattery', 'setPhoneBattery', 'Phone battery', 4));
        panel.appendChild(buildInputSwitch('phoneCharging', 'setPhoneCharging', 'Phone charging'));
        panel.appendChild(buildAhaService());
        panel.appendChild(buildInputSwitch('auxPlugged', 'setAuxPlugged', 'AUX plugged in'));
        panel.appendChild(buildDiscDrive());
        panel.appendChild(buildUsbSockets());
        panel.appendChild(buildOutsideSwitch());
        ui.link = el('div', 'margin-top:14px;font-size:12px;color:#999;', 'Connecting…');
        panel.appendChild(ui.link);
        // Outside the body: the body clips everything to the 800x480 screen.
        document.documentElement.appendChild(panel);
    }

    function addMark(percent, label, color) {
        var mark = el(
            'div',
            'position:absolute;top:0;left:' +
                percent +
                '%;transform:translateX(-50%);' +
                'text-align:center;color:' +
                color +
                ';white-space:nowrap;'
        );
        mark.appendChild(el('div', 'height:6px;width:1px;background:' + color + ';margin:0 auto;'));
        mark.appendChild(el('div', '', label));
        ui.marks.appendChild(mark);
    }

    function render() {
        if (!state) {
            return;
        }
        var span = state.maxC - state.minC;
        ui.slider.min = state.minC;
        ui.slider.max = state.maxC;
        if (document.activeElement !== ui.slider) {
            ui.slider.value = state.temperatureC;
        }
        ui.value.textContent = state.temperatureC + ' °C';
        if (!ui.marks.firstChild) {
            addMark(0, state.minC, '#777');
            addMark(((state.clearAtC - state.minC) / span) * 100, state.clearAtC, '#c80');
            addMark(((state.warnAtC - state.minC) / span) * 100, state.warnAtC, '#c00');
            addMark(100, state.maxC, '#777');
        }
        ui.status.textContent = state.over ? 'Over-temperature: ON' : 'Over-temperature: off';
        ui.status.style.color = state.over ? '#c00' : '#2a7';
        ui.note.textContent =
            'Warning from ' +
            state.warnAtC +
            ' °C, ends below ' +
            state.clearAtC +
            ' °C. The unit checks the sensor every ' +
            state.pollIntervalMs / 1000 +
            ' s.';
    }

    function onSlide() {
        var value = Number(ui.slider.value);
        ui.value.textContent = value + ' °C';
        if (sendTimer) {
            return;
        }
        sendTimer = setTimeout(function () {
            sendTimer = null;
            if (socket && socket.readyState === 1) {
                socket.send(
                    JSON.stringify({ type: 'setTemperature', value: Number(ui.slider.value) })
                );
            }
        }, SEND_THROTTLE_MS);
    }

    function connect(port) {
        socket = new WebSocket('ws://' + location.hostname + ':' + port);
        socket.onopen = function () {
            ui.link.textContent = 'Connected to the emulator';
        };
        socket.onmessage = function (event) {
            var message = JSON.parse(event.data);
            if (message.type === 'temperature') {
                state = message.state;
                render();
            } else if (message.type === 'discDrive') {
                renderDiscDrive(message.state);
            } else if (message.type === 'usbSockets') {
                renderUsbSockets(message.state);
            } else if (message.type === 'ahaService') {
                renderAhaService(message.state);
            } else if (message.type === 'mediaInputs') {
                Object.keys(ui.inputs).forEach(function (key) {
                    ui.inputs[key].checked = message.state[key];
                    ui.inputs[key].disabled = false;
                });
                Object.keys(ui.levels).forEach(function (key) {
                    var level = ui.levels[key];
                    level.slider.value = message.state[key];
                    level.slider.disabled = false;
                    level.text.textContent = level.label + ': ' + message.state[key];
                });
            }
        };
        socket.onclose = function () {
            ui.link.textContent = 'Emulator not connected, retrying…';
            setTimeout(function () {
                connect(port);
            }, RECONNECT_MS);
        };
    }

    document.addEventListener('DOMContentLoaded', function () {
        buildPanel();
        // The port is the server's setting, read from the same file the servers use.
        fetch('/emulator/runtime.json')
            .then(function (r) {
                return r.json();
            })
            .then(function (runtime) {
                connect(runtime.controlPort);
            });
    });
})();
