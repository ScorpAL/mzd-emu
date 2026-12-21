// Host page script: keeps the keyboard focus on the GUI frame, restarts the head unit's GUI and
// shows the frame as wide as the chosen panel draws it. It only calls focus() on the iframe element
// and sets its src attribute and its style; it never reads or writes the GUI document (see docs:
// host page design contract).
(function () {
    'use strict';

    var DISPLAY_KEY = 'mzd-emu-display-panel';

    function init() {
        var device = document.getElementById('device');
        var stage = document.getElementById('stage');
        var gui = document.getElementById('gui');
        var panel = document.getElementById('panel');
        var screenBox = document.getElementById('screen-box');
        var displayChoice = document.getElementById('display-choice');
        var displayPanel = document.getElementById('display-panel');
        var panels = window.DisplayPanels;
        if (!device || !stage || !gui) return;

        // Keys reach the GUI only while the frame has focus.
        function focusGui() {
            gui.focus();
        }
        var lastInputWasPointer = false;
        document.addEventListener(
            'pointerdown',
            function () {
                lastInputWasPointer = true;
            },
            true
        );
        document.addEventListener(
            'keydown',
            function () {
                lastInputWasPointer = false;
            },
            true
        );
        function isPanelControl(element) {
            return Boolean(
                element &&
                element !== gui &&
                panel &&
                /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(element.tagName) &&
                panel.contains(element)
            );
        }
        gui.addEventListener('load', focusGui);
        // Re-activating the window must not take the focus from a panel control being used.
        window.addEventListener('focus', function () {
            if (!isPanelControl(document.activeElement)) focusGui();
        });
        function focusGuiOutsideDisplayChoice(event) {
            if (displayChoice && event && displayChoice.contains(event.target)) return;
            focusGui();
        }
        device.addEventListener('pointerdown', focusGuiOutsideDisplayChoice);
        stage.addEventListener('pointerdown', focusGuiOutsideDisplayChoice);
        if (panel) {
            panel.addEventListener('change', function () {
                if (lastInputWasPointer) setTimeout(focusGui, 0);
            });
            panel.addEventListener('keydown', function (event) {
                if (event.key === 'Escape') focusGui();
            });
        }
        // The head unit restarted (the panel announces it, see panel.js): on the car the GUI process
        // ends and starts again, here the frame loads the GUI page again and the boot sequence begins.
        document.addEventListener('emulator:restart', function () {
            gui.setAttribute('src', gui.getAttribute('src'));
        });
        function savedPanel() {
            try {
                return window.localStorage.getItem(DISPLAY_KEY);
            } catch {
                return null;
            }
        }
        function showPanel(id) {
            var size = panels.shownSize(id);
            var scale = panels.scale(id);
            screenBox.style.width = size.width + 'px';
            screenBox.style.height = size.height + 'px';
            gui.style.transform =
                scale.x === 1 && scale.y === 1 ? '' : 'scale(' + scale.x + ', ' + scale.y + ')';
        }
        if (panels && screenBox && displayPanel) {
            panels.PANELS.forEach(function (entry) {
                var option = document.createElement('option');
                option.value = entry.id;
                option.textContent = entry.label;
                displayPanel.appendChild(option);
            });
            displayPanel.value = panels.panelId(savedPanel());
            showPanel(displayPanel.value);
            displayPanel.addEventListener('change', function () {
                showPanel(displayPanel.value);
                try {
                    window.localStorage.setItem(DISPLAY_KEY, displayPanel.value);
                } catch {
                    // Storage is blocked in this browser; the choice lasts until the page reloads.
                }
                if (lastInputWasPointer) setTimeout(focusGui, 0);
            });
        }
        // The frame may have finished loading before this script ran.
        focusGui();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
