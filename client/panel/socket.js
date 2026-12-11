// Control websocket client of the emulator panel: connects, reconnects with a growing delay and
// reports its status. It knows nothing about the DOM; the panel gives it the url and the callbacks.
(function () {
    'use strict';

    var helpers =
        typeof window !== 'undefined' && window.PanelHelpers
            ? window.PanelHelpers
            : module.require('./helpers.js');
    var OPEN = 1;

    // options: { url, WebSocketImpl, setTimeoutImpl, clearTimeoutImpl, onMessage(message), onStatus(status) }
    // Status values: 'connecting' (first attempt), 'open', 'retrying' (lost, waiting or trying again).
    function createSocketClient(options) {
        var WebSocketImpl = options.WebSocketImpl || WebSocket;
        var setTimeoutImpl = options.setTimeoutImpl || setTimeout;
        var clearTimeoutImpl = options.clearTimeoutImpl || clearTimeout;
        var onMessage = options.onMessage || function () {};
        var onStatus = options.onStatus || function () {};

        var socket = null;
        var timer = null;
        var closed = false;
        var delay = helpers.BACKOFF_START_MS;

        function scheduleRetry() {
            if (closed || timer !== null) {
                return;
            }
            var wait = delay;
            delay = helpers.nextBackoff(delay);
            timer = setTimeoutImpl(function () {
                timer = null;
                open();
            }, wait);
        }

        function open() {
            if (closed) {
                return;
            }
            var current = new WebSocketImpl(options.url);
            socket = current;
            current.onopen = function () {
                if (socket !== current) {
                    return;
                }
                delay = helpers.BACKOFF_START_MS;
                onStatus('open');
            };
            current.onmessage = function (event) {
                var message;
                try {
                    message = JSON.parse(event.data);
                } catch {
                    return;
                }
                onMessage(message);
            };
            current.onclose = function () {
                if (socket !== current) {
                    return;
                }
                socket = null;
                if (!closed) {
                    onStatus('retrying');
                    scheduleRetry();
                }
            };
        }

        function connect() {
            if (socket || timer !== null) {
                return;
            }
            closed = false;
            onStatus('connecting');
            open();
        }

        // Returns false when the socket is not open (the message is dropped).
        function send(message) {
            if (!socket || socket.readyState !== OPEN) {
                return false;
            }
            socket.send(JSON.stringify(message));
            return true;
        }

        function close() {
            closed = true;
            if (timer !== null) {
                clearTimeoutImpl(timer);
                timer = null;
            }
            if (socket) {
                var current = socket;
                socket = null;
                current.close();
            }
        }

        return { connect: connect, send: send, close: close };
    }

    var api = { createSocketClient: createSocketClient };

    if (typeof window !== 'undefined') {
        window.PanelSocket = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
