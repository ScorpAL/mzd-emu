const WebSocketServer = require('ws').Server;

const logger = require('./logger');
const startup = require('./mmui/services/startup');
const temperatureService = require('./mmui/services/temperatureService');
const vehicleState = require('./mmui/services/vehicleState');
const { createControlServer } = require('./mmui/controlPanel');
const handleMmuiEvent = require('./mmui/dispatcher');
const { createDbapiHandler } = require('./dbapi/dbapiServer');
const { createAppsdkHandler } = require('./appsdk/appsdkServer');
const dbapiPlugins = require('./dbapi/plugins');
const appsdkServices = require('./appsdk/services');
const fmradioApp = require('./mmui/uia/fmradioApp');
const amradioApp = require('./mmui/uia/amradioApp');
const cdApp = require('./mmui/uia/cdApp');
const aharadioApp = require('./mmui/uia/aharadioApp');
const stitcherApp = require('./mmui/uia/stitcherApp');
const auxinApp = require('./mmui/uia/auxinApp');
const usbaudioApp = require('./mmui/uia/usbaudioApp');

const runtime = require('./config/runtime.json');

// The ports come from config/runtime.json. MZD_<NAME>_PORT (for example MZD_GUIIFM_PORT) overrides one of
// them, so a second copy, such as the one the tests start, does not collide with a running emulator.
function portFor(name, configured, env = process.env) {
    const text = env[`MZD_${name.toUpperCase()}_PORT`];
    const port = Number(text);
    return text && Number.isInteger(port) && port >= 0 && port <= 65535 ? port : configured;
}

const PORTS = {
    guiifm: portFor('guiifm', runtime.guiifmPort),
    appsdk: portFor('appsdk', runtime.appsdkPort),
    dbapi: portFor('dbapi', runtime.dbapiPort),
    control: portFor('control', runtime.controlPort)
};

function parseMessage(message, scope) {
    try {
        return JSON.parse(message.toString());
    } catch (error) {
        logger.error(scope, 'Invalid JSON message: %s', error.message);
        return null;
    }
}

// The DBAPI and APPSDK sockets: the GUI sends requests, `handle(ws, data)` answers them. Anything
// that is no request is only noted for debugging.
function attachRequestEndpoint(server, scope, handle) {
    server.on('connection', (ws) => {
        logger.debug(scope, 'Client connected');
        ws.on('error', (error) => logger.error(scope, 'WebSocket error: %s', error.message));
        ws.on('close', () => logger.debug(scope, 'Client disconnected'));
        ws.on('message', (message) => {
            const data = parseMessage(message, scope);
            if (data) {
                logger.debug(scope, 'Received message type=%s', data.msgType || 'unknown');
                // A handler that throws must not take the emulator down (see the guiifm socket).
                try {
                    handle(ws, data);
                } catch (error) {
                    logger.error(scope, 'Request failed: %s', error.stack);
                }
            }
        });
    });
}

function attachGuiifmEndpoint(server, emulatorControls) {
    server.on('connection', (ws) => {
        logger.success('gui', 'connected');
        if (emulatorControls) {
            temperatureService.attach(ws);
        }
        startup.sendCurrentTimeEpoch(ws);

        const clockSyncIntervalId =
            startup.CLOCK_SYNC_INTERVAL_MS > 0
                ? setInterval(
                      () => startup.sendCurrentTimeEpoch(ws),
                      startup.CLOCK_SYNC_INTERVAL_MS
                  )
                : null;

        // Each service keeps one close listener per GUI connection (a dozen by now); Node warns at 10.
        ws.setMaxListeners(30);
        ws.on('error', (error) => logger.error('guiifm', 'WebSocket error: %s', error.message));
        ws.on('close', () => {
            if (clockSyncIntervalId) {
                clearInterval(clockSyncIntervalId);
            }
            logger.info('gui', 'disconnected');
        });
        ws.on('message', (message) => {
            const data = parseMessage(message, 'guiifm');
            if (!data) {
                return;
            }
            if (typeof data.uiaId !== 'string' || typeof data.eventId !== 'string') {
                logger.warn('guiifm', 'Ignored message without uiaId/eventId');
                return;
            }
            logger.debug('guiifm', 'Received event=%s uiaId=%s', data.eventId, data.uiaId);
            // A handler that throws must not take the emulator down (an exception thrown from
            // a ws listener is uncaught: the process would exit, and the socket stays wedged).
            try {
                handleMmuiEvent(ws, data.uiaId, data.eventId, data.params);
            } catch (error) {
                logger.error(
                    'guiifm',
                    'Event %s of %s failed: %s',
                    data.eventId,
                    data.uiaId,
                    error.stack
                );
            }
        });
    });
}

// The GUI socket and the emulator controls matter to the user; the other two only answer requests.
const QUIET_SCOPES = ['appsdk', 'dbapi'];

// Resolves with the port the server got once it listens (with port 0 the system picks a free one),
// rejects if it cannot listen (for example, the port is taken).
function listening(server, scope) {
    return new Promise((resolve, reject) => {
        const onError = (error) => {
            server.off('listening', onListening);
            reject(new Error(`${scope}: ${error.message}`, { cause: error }));
        };
        const onListening = () => {
            server.off('error', onError);
            server.on('error', (error) => logger.error(scope, 'Server error: %s', error.message));
            const { port } = server.address();
            const log = QUIET_SCOPES.includes(scope) ? logger.debug : logger.info;
            log(scope, 'Listening on ws://localhost:%d', port);
            resolve(port);
        };
        server.once('error', onError);
        server.once('listening', onListening);
    });
}

function closeServer(server) {
    return new Promise((resolve) => {
        server.close(() => resolve());
        // ws does not close connected clients itself; without this close() waits
        // for them forever and the process (and its clock sync timers) stays alive.
        server.clients.forEach((client) => client.terminate());
    });
}

// Starts the MMUI sockets. Nothing happens on require(); the caller decides the ports (0 = any free
// one) and owns the result: `ports` are the ports actually listened on, `close()` stops everything.
// If any socket cannot listen, the ones already started are closed and the promise rejects.
async function createMmuiServers(options = {}) {
    const ports = { ...PORTS, ...options.ports };
    // The entertainment sources the emulator has (each registers with the audio source manager).
    fmradioApp.register();
    amradioApp.register();
    cdApp.register();
    auxinApp.register();
    usbaudioApp.register();
    aharadioApp.register();
    stitcherApp.register();
    const emulatorControls = options.emulatorControls ?? runtime.emulatorControls;

    const guiifm = new WebSocketServer({ port: ports.guiifm });
    attachGuiifmEndpoint(guiifm, emulatorControls);
    const appsdk = new WebSocketServer({ port: ports.appsdk });
    attachRequestEndpoint(appsdk, 'appsdk', createAppsdkHandler(appsdkServices));
    const dbapi = new WebSocketServer({ port: ports.dbapi });
    attachRequestEndpoint(dbapi, 'dbapi', createDbapiHandler(dbapiPlugins));
    const servers = { guiifm, appsdk, dbapi };
    // The emulator's own controls (temperature slider) are off unless runtime.json asks for them.
    if (emulatorControls) {
        servers.control = createControlServer(ports.control);
    }

    const entries = Object.entries(servers);
    const close = () => Promise.all(entries.map(([, server]) => closeServer(server)));
    const results = await Promise.allSettled(
        entries.map(([scope, server]) => listening(server, scope))
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) {
        await close();
        throw failed.reason;
    }
    return {
        ports: Object.fromEntries(entries.map(([scope], i) => [scope, results[i].value])),
        servers,
        close
    };
}

async function main() {
    let mmui = null;
    // Installed first, so a signal during start-up also ends the process cleanly.
    const shutdown = (signal) => {
        logger.info('mmui', 'Stopping after %s', signal);
        Promise.resolve(mmui && mmui.close()).finally(() => process.exit(0));
    };
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
    try {
        // The vehicle first: a profile with an error stops the start and lists every error.
        vehicleState.load();
    } catch (error) {
        const lines = error.errors || [error.message];
        logger.error('mmui', 'Could not load the vehicle profile:');
        lines.forEach((line) => logger.error('mmui', '%s', line));
        process.exit(1);
    }
    try {
        mmui = await createMmuiServers();
    } catch (error) {
        logger.error('mmui', 'Could not start: %s', error.message);
        process.exit(1);
    }
    // A parent that forked this process with an IPC channel (the tests) learns the real ports here.
    if (process.send) {
        process.send({ type: 'listening', ports: mmui.ports });
    }
}

if (require.main === module) {
    main();
}

module.exports = {
    PORTS,
    portFor,
    parseMessage,
    createMmuiServers
};
