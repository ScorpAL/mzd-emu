const logger = require('../logger');
const protocol = require('./protocol');
const sendContextChange = protocol.sendContextChange;
const commonApp = require('./uia/commonApp');
const systemApp = require('./uia/systemApp');
const syssettingsApp = require('./uia/syssettingsApp');
const sysupdateApp = require('./uia/sysupdateApp');
const vehsettingsApp = require('./uia/vehsettingsApp');
const audiosettingsApp = require('./uia/audiosettingsApp');
const btpairingApp = require('./uia/btpairingApp');
const netmgmtApp = require('./uia/netmgmtApp');
const schedmaintApp = require('./uia/schedmaintApp');
const ecoenergyApp = require('./uia/ecoenergyApp');
const stitcherApp = require('./uia/stitcherApp');
const fmradioApp = require('./uia/fmradioApp');
const amradioApp = require('./uia/amradioApp');
const cdApp = require('./uia/cdApp');
const auxinApp = require('./uia/auxinApp');
const usbaudioApp = require('./uia/usbaudioApp');
const routing = require('./routing');
const audioSourceManager = require('./services/audioSourceManager');

// Every application, plus the common one for the shared Global.* events, owns its events: each
// exports its `uiaId` and `events`, a table of eventId -> handler(ws, params, uiaId, eventId),
// like the per-library decision tables of the firmware (see docs/NATIVE_MAP.md).
const applications = [
    commonApp,
    systemApp,
    ecoenergyApp,
    stitcherApp,
    schedmaintApp,
    syssettingsApp,
    audiosettingsApp,
    sysupdateApp,
    btpairingApp,
    netmgmtApp,
    vehsettingsApp,
    fmradioApp,
    amradioApp,
    cdApp,
    auxinApp,
    usbaudioApp
];

// One decision table per application: { uiaId: { eventId: handler } }. Two applications may
// own the same event id (the FM and AM radio both have SelectSeekNext); the same id twice in one
// application is a mistake. The Global.* events belong to the common library
// (libjciuiacommon.so routes them to the applications), so they all go into the `common` table
// whichever module implements them. The player buttons (Global.Pause, Global.Next ...) are shared by
// the sources: the firmware routes them to the focused source, and the emulator calls the handler of
// every source that lists the event in `sharedEvents`; each handler acts only while its source plays.
// Any other event owned twice is a mistake.
function buildEventTables(modules) {
    const tables = {};
    const shared = new Set();
    modules.forEach((module) => {
        Object.keys(module.events).forEach((eventId) => {
            const uiaId = eventId.startsWith('Global.') ? 'common' : module.uiaId;
            const table = (tables[uiaId] = tables[uiaId] || {});
            const isShared = (module.sharedEvents || []).includes(eventId);
            if (!Object.prototype.hasOwnProperty.call(table, eventId)) {
                table[eventId] = module.events[eventId];
                if (isShared) {
                    shared.add(`${uiaId}/${eventId}`);
                }
            } else if (isShared && shared.has(`${uiaId}/${eventId}`)) {
                const earlier = table[eventId];
                const handler = module.events[eventId];
                table[eventId] = (...args) => {
                    earlier(...args);
                    handler(...args);
                };
            } else {
                throw new Error(`Event handled twice by ${uiaId}: ${eventId}`);
            }
        });
    });
    return tables;
}

const eventTables = buildEventTables(applications);

// The GUI addresses the common library as "common" or "Common".
function senderOf(uiaId) {
    return uiaId === 'Common' ? 'common' : uiaId;
}

function owns(table, eventId) {
    return Object.prototype.hasOwnProperty.call(table, eventId);
}

// The row of a sender's event in routing.js, or undefined. Own properties only: the ids come
// from the GUI and may be named like Object.prototype members ('constructor', 'toString').
function routeOf(sender, eventId) {
    return owns(routing, sender) && owns(routing[sender], eventId)
        ? routing[sender][eventId]
        : undefined;
}

// How an event of this sender is answered: its own table, the common table for the Global.*
// events, then the row of routing.js. Returns { handler, answered } or null when nothing answers
// it; `answered` is false for a row that only logs (notEmulated, ignored).
// The common table is shared by all senders although the firmware picks the row of a Global.*
// event by the focused context, not by the sender (the emulator has no focus of its own).
function findHandler(uiaId, eventId) {
    const sender = senderOf(uiaId);
    const own = owns(eventTables, sender) ? eventTables[sender] : null;
    if (own && owns(own, eventId)) {
        return { handler: own[eventId], answered: true };
    }
    if (eventId.startsWith('Global.') && owns(eventTables.common, eventId)) {
        return { handler: eventTables.common[eventId], answered: true };
    }
    const route = routeOf(sender, eventId);
    if (!route) {
        return null;
    }
    if (route.handledBy) {
        return { handler: eventTables[route.handledBy][eventId], answered: true };
    }
    if (route.activate) {
        return { handler: (ws) => audioSourceManager.activate(ws, route.activate), answered: true };
    }
    if (route.opensContext) {
        return {
            handler: (ws) => sendContextChange(ws, uiaId, route.opensContext),
            answered: true
        };
    }
    if (route.ignored) {
        return {
            handler: () =>
                logger.debug('dispatcher', '%s from %s ignored: %s', eventId, uiaId, route.ignored),
            answered: false
        };
    }
    return {
        handler: () =>
            logger.info(
                'dispatcher',
                '%s from %s is not emulated: %s',
                eventId,
                uiaId,
                route.notEmulated
            ),
        answered: false
    };
}

// A short, one-line view of an event's payload for the log.
function describePayload(params) {
    const payload = params && params.payload !== undefined ? params.payload : params;
    const text = payload === undefined ? '' : JSON.stringify(payload);
    return text.length > 80 ? text.slice(0, 77) + '...' : text;
}

const handleMmuiEvent = function (ws, uiaId, eventId, params) {
    const found = findHandler(uiaId, eventId);
    // Set... events are the user changing something; show them next to the screen changes.
    if (found && found.answered && /^Set[A-Z]/.test(eventId)) {
        logger.info('setting', '%s %s', eventId, describePayload(params));
    }
    // Any other user action leaves the simulated Stitcher connection attempt.
    if (eventId !== 'SelectStitcher') {
        stitcherApp.cancelConnect(ws);
    }
    if (found) {
        found.handler(ws, params, uiaId, eventId);
    } else {
        logger.warn('dispatcher', 'unhandled %s from %s', eventId, uiaId);
    }
    return true;
};

module.exports = handleMmuiEvent;
module.exports.buildEventTables = buildEventTables;
module.exports.eventTables = eventTables;
