// Host page script: keeps the keyboard focus on the GUI frame and restarts the head unit's GUI.
// It only calls focus() on the iframe element and sets its src attribute; it never reads or writes
// the GUI document (see docs: host page design contract).
(function () {
    'use strict';

    function init() {
        var device = document.getElementById('device');
        var stage = document.getElementById('stage');
        var gui = document.getElementById('gui');
        var panel = document.getElementById('panel');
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
        device.addEventListener('pointerdown', focusGui);
        stage.addEventListener('pointerdown', focusGui);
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
        // The frame may have finished loading before this script ran.
        focusGui();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
