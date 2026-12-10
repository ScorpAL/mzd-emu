const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const services = require('./services');
const { createAppsdkHandler } = require('./appsdkServer');
const { createMockWs } = require('../testing/mockWs');

const handle = createAppsdkHandler(services);

// The reply `params` of a request, or the whole frame when it is an error.
function ask(serviceName, methodName, params) {
    const ws = createMockWs();
    handle(ws, { msgType: 'method', serviceName, methodName, reqId: 1, params });
    return ws.messages[0];
}

describe('the APPSDK services', () => {
    it('answer exactly the services and methods the emulated GUI applications call', () => {
        assert.deepEqual(
            Object.fromEntries(Object.entries(services).map(([name, s]) => [name, Object.keys(s)])),
            {
                msg: ['Connect', 'Disconnect', 'GetNewMessagesList', 'GetPresetMessageList'],
                fav: ['GetFavoriteList'],
                navifav: ['GetFavoriteList', 'GetFavoritesCount'],
                usbms: ['BrowseContext', 'GetAlphabet']
            }
        );
    });

    // Request, and the keys the GUI reads from the reply (jci/gui/apps, cited in services.js).
    const replies = [
        ['msg', 'Connect', {}, { status: 100, connection: 1 }],
        ['msg', 'Disconnect', {}, {}],
        ['msg', 'GetNewMessagesList', {}, { status: 107 }],
        [
            'msg',
            'GetPresetMessageList',
            {},
            { list: { presetMessagesCount: 0, presetMessages: [] } }
        ],
        [
            'fav',
            'GetFavoriteList',
            { category: 1 },
            { return_category: 1, favList: { arr_fav: [] } }
        ],
        ['navifav', 'GetFavoriteList', {}, { FavoriteList: { favoriteList: [], count: 0 } }],
        ['navifav', 'GetFavoritesCount', undefined, { count: 0 }],
        ['usbms', 'BrowseContext', {}, { browseContextReply: { totalCount: 0, itemList: [] } }],
        ['usbms', 'GetAlphabet', {}, { getAlphabetReply: { item: [] } }]
    ];
    for (const [serviceName, methodName, params, expected] of replies) {
        it(`${serviceName}.${methodName} is answered with nothing in it`, () => {
            assert.deepEqual(ask(serviceName, methodName, params), {
                msgType: 'methodResponse',
                serviceName,
                methodName,
                reqId: 1,
                params: expected
            });
        });
    }

    it('the msg connection handle is not 0, which the GUI reads as "no connection"', () => {
        assert.ok(ask('msg', 'Connect', {}).params.connection);
    });

    it('the services of applications that are not emulated get the error frame', () => {
        for (const [serviceName, methodName] of [
            ['cd', 'GetFolderContents_Req'],
            ['sxms', 'GetChannelList'],
            ['msg', 'GetMessageList'],
            ['fav', 'GetFavoriteContactDetail']
        ]) {
            assert.equal(ask(serviceName, methodName, {}).msgType, 'methodErrorResponse');
        }
    });
});
