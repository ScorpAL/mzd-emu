const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { CONTRACT } = require('./guiContract');

// Compares the contract table with the GUI itself, so that a table that has gone stale fails here
// and nowhere else. It needs the firmware tree (jci/gui), which is not part of the repository: when
// it is missing the tests are skipped, loudly. Nothing else under server/ reads jci/gui.
const appsDir = path.join(__dirname, '..', '..', 'jci', 'gui', 'apps');
const hasGui = fs.existsSync(appsDir);
const SKIP = `jci/gui is not present (looked in ${appsDir}): the GUI contract table was NOT checked against the GUI`;
if (!hasGui) {
    console.error(`SKIPPED guiContract.jci.test.js: ${SKIP}`);
}

const guiFile = (relative) => fs.readFileSync(path.join(appsDir, relative), 'utf8');
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The lines of the function `Class.prototype.<name> = function ...` (up to the next prototype function).
function handlerBody(source, name) {
    const lines = source.split('\n');
    const start = lines.findIndex((line) => new RegExp(`\\.prototype\\.${name}\\s*=`).test(line));
    assert.notEqual(start, -1, `no handler ${name}`);
    let end = start + 1;
    while (end < lines.length && !/\.prototype\.\w+\s*=/.test(lines[end])) {
        end++;
    }
    return lines.slice(start, end).join('\n');
}

// Does the handler read payload.<path>? A handler may copy payload.<prefix> into a variable (the row's
// `alias`, { prefix: 'name' }) and read the keys from there, in any function of the file.
function readsPath(source, body, row, path) {
    if (body.includes(`payload.${path}`)) {
        return true;
    }
    for (const [prefix, variable] of Object.entries(row.alias || {})) {
        const rest =
            prefix === ''
                ? path
                : path.startsWith(prefix + '.')
                  ? path.slice(prefix.length + 1)
                  : null;
        const copied = prefix === '' ? 'msg.params.payload' : `payload.${prefix}`;
        // A part of an aliased object that the GUI hands to a helper: the parent's variable is read
        // at that part (`_cached.length`) and the helper reads the keys from its own variable.
        const parent = Object.entries(row.alias || {}).find(
            ([head]) => head !== '' && prefix.startsWith(head + '.')
        );
        const viaParent =
            parent !== undefined &&
            body.includes(`payload.${parent[0]}`) &&
            source.includes(`${parent[1]}.${prefix.slice(parent[0].length + 1)}`);
        if (
            rest !== null &&
            (body.includes(copied) || viaParent) &&
            source.includes(`${variable}.${rest}`)
        ) {
            return true;
        }
    }
    return false;
}

// The keys of the object `this._contextTable = { ... }`, one nesting level deep.
function contextKeys(source) {
    const lines = source.slice(source.search(/this\._contextTable\s*=\s*\{/)).split('\n');
    const keys = [];
    let depth = 0;
    for (const line of lines) {
        const key = line.match(/^\s*["']?(\w+)["']?\s*:\s*(\{|$)/);
        if (key && depth === 1) {
            keys.push(key[1]);
        }
        for (const char of line.replace(/(["']).*?\1/g, '')) {
            depth += char === '{' ? 1 : char === '}' ? -1 : 0;
        }
        if (depth === 0 && keys.length) {
            break;
        }
    }
    return keys;
}

// The events the GUI of an application sends: sendEventToMmui(this.uiaId | "<uiaId>", "<event>") and
// the list items' appData / mmuiEvent / eventName values (which the callbacks pass on), without the
// Global.* events. Only what a scan of the source can see; the contract lists exactly that.
function sentEvents(source, uiaId) {
    // Lines that are comments in the GUI (a commented-out sendEventToMmui) send nothing.
    source = source
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .join('\n');
    const found = new Set();
    const direct = new RegExp(
        `sendEventToMmui\\(\\s*(?:this\\.uiaId|self\\.uiaId|["']${uiaId}["'])\\s*,\\s*["']([\\w.]+)["']`,
        'g'
    );
    for (const match of source.matchAll(direct)) {
        found.add(match[1]);
    }
    for (const match of source.matchAll(
        /(?:appData|mmuiEvent|eventName)\s*:\s*["']((?:Select|Set)\w+)["']/g
    )) {
        found.add(match[1]);
    }
    return [...found].filter((eventId) => !eventId.startsWith('Global.')).sort();
}

describe('GUI contract table against the GUI source', { skip: hasGui ? false : SKIP }, () => {
    for (const [uiaId, app] of Object.entries(CONTRACT.apps)) {
        const file = Object.values(app.messages)[0].cite.split(':')[0];

        describe(uiaId, () => {
            it('every message is a key of the GUI message table on its cited line and its handler reads its paths', () => {
                const source = guiFile(file);
                for (const [msgId, row] of Object.entries(app.messages)) {
                    const line = Number(row.cite.split(':')[1]);
                    const cited = source.split('\n')[line - 1];
                    const entry = cited.match(
                        new RegExp(`^\\s*["']${escape(msgId)}["']\\s*:\\s*this\\.(\\w+)\\.bind`)
                    );
                    assert.ok(entry, `${msgId}: ${row.cite} is ${cited}`);
                    const body = handlerBody(source, entry[1]);
                    for (const read of [...row.reads, ...(row.optional || [])]) {
                        assert.ok(
                            readsPath(source, body, row, read),
                            `${msgId}: ${entry[1]} never reads payload.${read}`
                        );
                    }
                    for (const [path, values] of Object.entries(row.enums || {})) {
                        assert.ok(
                            [...row.reads, ...(row.optional || [])].includes(path),
                            `${msgId}: enum of ${path}, not read`
                        );
                        for (const value of row.enumsFromNative ? [] : values) {
                            assert.ok(
                                source.includes(`"${value}"`) || source.includes(`'${value}'`),
                                `${msgId}: the GUI has no string ${value}`
                            );
                        }
                    }
                }
            });

            it('the contexts are exactly the keys of the GUI context table', () => {
                assert.deepEqual([...app.contexts].sort(), contextKeys(guiFile(file)).sort());
            });

            it('the events are exactly the ones the GUI sends', () => {
                assert.deepEqual([...app.events].sort(), sentEvents(guiFile(file), uiaId));
            });

            it('the events sent through a variable are strings of the GUI', () => {
                const source = guiFile(file);
                for (const eventId of app.eventsViaVariables || []) {
                    assert.ok(
                        source.includes(`"${eventId}"`) || source.includes(`'${eventId}'`),
                        eventId
                    );
                }
            });
        });
    }
});

// The contexts that routing.js opens must be contexts of the GUI of the sender.
describe('routing.js against the GUI source', { skip: hasGui ? false : SKIP }, () => {
    for (const [sender, events] of Object.entries(require('../mmui/routing'))) {
        const rows = Object.entries(events).filter(([, row]) => row.opensContext);
        if (rows.length) {
            it(`${sender}: every opensContext is a context of the GUI`, () => {
                const keys = contextKeys(guiFile(`${sender}/js/${sender}App.js`));
                for (const [eventId, row] of rows) {
                    assert.ok(keys.includes(row.opensContext), `${eventId} -> ${row.opensContext}`);
                }
            });
        }
    }
});

// The DBAPI replies: the cited callback reads each key, and the GUI does ask for the method.
describe('DBAPI contract table against the GUI source', { skip: hasGui ? false : SKIP }, () => {
    for (const [method, row] of Object.entries(CONTRACT.dbapi)) {
        it(`${method}: the callback reads its keys`, () => {
            const [file, line] = row.cite.split(':');
            const source = guiFile(file);
            const cited = source.split('\n')[Number(line) - 1];
            const name = cited.match(/\.prototype\.(\w+)\s*=\s*function/);
            assert.ok(name, `${row.cite} is ${cited}`);
            const body = handlerBody(source, name[1]);
            for (const key of row.reads) {
                const prefix = row.prefix || 'params';
                assert.ok(
                    body.includes(`${prefix}.${key}`),
                    `${name[1]} never reads ${prefix}.${key}`
                );
            }
            for (const keys of Object.values(row.items)) {
                for (const key of keys) {
                    assert.ok(body.includes(`.${key}`), `${name[1]} never reads .${key}`);
                }
            }
            const [api, methodName] = method.split('.');
            assert.ok(
                new RegExp(`sendRequestToDbapi\\(.*"${api}"\\s*,\\s*"${methodName}"`).test(source),
                `the GUI never asks for ${method}`
            );
        });
    }
});

// The tuning grids of the tuner service are the ones of the GUI's tuner control.
describe('tuner grids against Tuner4Ctrl.js', { skip: hasGui ? false : SKIP }, () => {
    const control = fs.readFileSync(
        path.join(appsDir, '..', 'common', 'controls', 'Tuner4', 'js', 'Tuner4Ctrl.js'),
        'utf8'
    );
    for (const [region, bands] of Object.entries(require('../mmui/services/tuner').GRIDS)) {
        for (const [band, segments] of Object.entries(bands)) {
            for (const segment of segments) {
                it(`${region} ${band} ${segment.name}`, () => {
                    const escaped = segment.name.replace(/[()]/g, '\\$&');
                    const entry = control.match(
                        new RegExp(
                            `"${escaped}":\\s*\\{"name"\\s*:\\s*"${escaped}",\\s*"low"\\s*:\\s*(\\d+),\\s*"high"\\s*:\\s*(\\d+),\\s*"stepInc"\\s*:\\s*(\\d+)`
                        )
                    );
                    assert.ok(entry, `no ${segment.name} in Tuner4Ctrl.js`);
                    assert.deepEqual(
                        { low: Number(entry[1]), high: Number(entry[2]), step: Number(entry[3]) },
                        { low: segment.low, high: segment.high, step: segment.step }
                    );
                });
            }
        }
    }
});
