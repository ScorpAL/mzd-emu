// Pure helpers of the host page: which panels the 800x480 picture can be shown on and how wide
// each one draws it. No DOM access here, so the same file runs in the browser (window.DisplayPanels)
// and in node tests.
(function () {
    'use strict';

    var SCREEN_WIDTH = 800;
    var SCREEN_HEIGHT = 480;
    var DEFAULT_PANEL = 'square';

    // Factory panels have 800x480 pixels that are wider than tall, so they are described by their
    // visible area in millimetres. The aftermarket panels have 1920x720 nearly square pixels and
    // scale the picture up to fill them. `square` shows the picture pixel for pixel.
    var PANELS = [
        { id: 'square', label: 'Square pixels (800 x 480)' },
        { id: 'factory-7', label: 'Factory 7-inch', widthMm: 154, heightMm: 85 },
        { id: 'factory-8', label: 'Factory 8-inch', widthMm: 177, heightMm: 100 },
        {
            id: 'aftermarket-wide',
            label: 'Aftermarket 10.25 / 12.3-inch (1920 x 720)',
            pixelWidth: 1920,
            pixelHeight: 720
        }
    ];

    function findPanel(id) {
        for (var i = 0; i < PANELS.length; i += 1) {
            if (PANELS[i].id === id) return PANELS[i];
        }
        return null;
    }

    function panelId(saved) {
        return findPanel(saved) ? saved : DEFAULT_PANEL;
    }

    function shownSize(id) {
        var panel = findPanel(id);
        if (panel && panel.pixelWidth) {
            return { width: panel.pixelWidth, height: panel.pixelHeight };
        }
        if (panel && panel.widthMm) {
            return {
                width: Math.round((SCREEN_HEIGHT * panel.widthMm) / panel.heightMm),
                height: SCREEN_HEIGHT
            };
        }
        return { width: SCREEN_WIDTH, height: SCREEN_HEIGHT };
    }

    function scale(id) {
        var size = shownSize(id);
        return { x: size.width / SCREEN_WIDTH, y: size.height / SCREEN_HEIGHT };
    }

    var api = {
        SCREEN_WIDTH: SCREEN_WIDTH,
        SCREEN_HEIGHT: SCREEN_HEIGHT,
        DEFAULT_PANEL: DEFAULT_PANEL,
        PANELS: PANELS,
        panelId: panelId,
        shownSize: shownSize,
        scale: scale
    };

    if (typeof window !== 'undefined') {
        window.DisplayPanels = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
