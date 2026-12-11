const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const dispatcher = require('./dispatcher');
const routing = require('./routing');
const systemApp = require('./uia/systemApp');
const audioSourceManager = require('./services/audioSourceManager');
const { CONTRACT } = require('../testing/guiContract');
const { createMockWs, contextPaths } = require('../testing/mockWs');
const { captureLogs } = require('../testing/logs');
const { useCleanState } = require('../testing/state');

const rows = Object.entries(routing).flatMap(([sender, events]) =>
    Object.entries(events).map(([eventId, row]) => ({ sender, eventId, row }))
);
const rowsOf = (kind) => rows.filter(({ row }) => kind in row);

function dispatch(uiaId, eventId) {
    const ws = createMockWs();
    dispatcher(ws, uiaId, eventId, {});
    return ws;
}

describe('routing table', () => {
    useCleanState();

    it('every row has exactly one kind and a value', () => {
        for (const { sender, eventId, row } of rows) {
            const where = `${sender} ${eventId}`;
            const kinds = Object.keys(row);
            assert.equal(kinds.length, 1, where);
            assert.ok(
                ['handledBy', 'activate', 'opensContext', 'notEmulated', 'ignored'].includes(
                    kinds[0]
                ),
                where
            );
            assert.match(row[kinds[0]], /\S/, where);
        }
    });

    it('no row repeats an event that the sender already has in its own table', () => {
        for (const { sender, eventId } of rows) {
            assert.equal(
                Object.hasOwn(dispatcher.eventTables[sender] ?? {}, eventId),
                false,
                `${sender} ${eventId}`
            );
        }
    });

    it('every handledBy row reaches the named handler, and only because of the row', (t) => {
        const logs = captureLogs(t, 'warn');
        assert.ok(rowsOf('handledBy').length > 5);
        for (const { sender, eventId, row } of rowsOf('handledBy')) {
            const where = `${sender} ${eventId}`;
            const table = dispatcher.eventTables[row.handledBy];
            assert.ok(Object.hasOwn(table, eventId), `${where}: ${row.handledBy} has no such row`);
            const original = table[eventId];
            const calls = [];
            table[eventId] = (...args) => calls.push(args);
            const saved = routing[sender][eventId];
            try {
                const ws = createMockWs();
                const params = { payload: {} };
                dispatcher(ws, sender, eventId, params);
                assert.equal(calls.length, 1, where);
                assert.deepEqual(calls[0], [ws, params, sender, eventId], where);

                // Without the row nothing answers the event.
                delete routing[sender][eventId];
                dispatcher(createMockWs(), sender, eventId, params);
                assert.equal(calls.length, 1, `${where}: the handler was reached without the row`);
                assert.ok(
                    logs.find({ level: 'warn', message: `unhandled ${eventId} from ${sender}` }),
                    where
                );
            } finally {
                table[eventId] = original;
                routing[sender][eventId] = saved;
            }
        }
    });

    it('every opensContext row opens that context of the sender', () => {
        assert.ok(rowsOf('opensContext').length > 5);
        for (const { sender, eventId, row } of rowsOf('opensContext')) {
            assert.deepEqual(
                contextPaths(dispatch(sender, eventId)),
                [`${sender}/${row.opensContext}`],
                `${sender} ${eventId}`
            );
        }
    });

    it('notEmulated rows log at info and ignored rows at debug; neither sends anything or warns', (t) => {
        const logs = captureLogs(t, 'debug');
        for (const { sender, eventId, row } of [...rowsOf('notEmulated'), ...rowsOf('ignored')]) {
            const where = `${sender} ${eventId}`;
            assert.deepEqual(dispatch(sender, eventId).messages, [], where);
            const [level, text] = row.notEmulated
                ? ['info', 'is not emulated']
                : ['debug', 'ignored'];
            assert.ok(
                logs.find({
                    level,
                    scope: 'dispatcher',
                    message: `${eventId} from ${sender} ${text}: ${row.notEmulated ?? row.ignored}`
                }),
                where
            );
        }
        assert.equal(logs.count({ level: 'warn' }), 0);
    });

    it('the source items of the Entertainment list activate their source', () => {
        const sources = {
            SelectRadioFM: 'fmradio',
            SelectRadioAM: 'amradio',
            SelectAuxIn: 'auxin',
            SelectUSBA: 'usba',
            SelectUSBB: 'usbb'
        };
        for (const [eventId, source] of Object.entries(sources)) {
            assert.ok(CONTRACT.apps.system.events.includes(eventId), eventId);
            assert.deepEqual(routing.system[eventId], { activate: source }, eventId);
            assert.ok(audioSourceManager.SOURCES.includes(source), source);
        }
    });

    it('every activate row hands its source to the audio source manager', (t) => {
        assert.ok(rowsOf('activate').length >= 5);
        for (const { sender, eventId, row } of rowsOf('activate')) {
            const activate = t.mock.method(audioSourceManager, 'activate', () => true);
            const ws = createMockWs();
            dispatcher(ws, sender, eventId, {});
            assert.deepEqual(activate.mock.calls[0].arguments, [ws, row.activate], eventId);
            activate.mock.restore();
        }
    });

    it('no event the system GUI sends opens a context the system GUI does not have', (t) => {
        captureLogs(t, 'error');
        for (const eventId of [...CONTRACT.apps.system.events, 'SelectFoobar']) {
            const ws = createMockWs();
            dispatcher(ws, 'system', eventId, {});
            systemApp.cancelColdStart(ws);
            for (const path of contextPaths(ws).filter((p) => p.startsWith('system/'))) {
                assert.ok(
                    CONTRACT.apps.system.contexts.includes(path.slice('system/'.length)),
                    `${eventId} opened ${path}`
                );
            }
        }
    });
});
