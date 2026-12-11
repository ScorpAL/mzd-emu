// The APPSDK services the emulator answers, and what they answer. The services behind them (the
// message, favorites and USB media services of the firmware) are not emulated: every reply here
// is the smallest one that the GUI accepts as "nothing there", so that a screen does not wait
// for an answer that never comes. A reply with content comes with the application that needs it (the
// disc unit and the USB media service).
// Each reply lists the keys the GUI reads and where (paths relative to jci/gui/apps).
//
// A request that has no method here gets the error reply of appsdkServer.js. That is what the
// GUI of the applications that are not emulated gets: sxms (weather,
// SiriusXM) and msg.GetMessageList (the email and SMS applications), and fav.GetFavoriteContactDetail,
// whose callback ends its loading spinner on an error.

const discDrive = require('../mmui/services/discDrive');
const usbPorts = require('../mmui/services/usbPorts');
const usbBrowse = require('../mmui/services/usbBrowse');

// The handle of a "connection" of the msg service. The GUI only needs a value that is not 0
// (system/js/systemApp.js:2286-2296, syssettings/js/syssettingsApp.js:4469); the number is the
// emulator's choice (EC 34).
const MSG_CONNECTION = 1;

// The item type of a track in the list of the CD (cd/js/cdApp.js:1572, case 84: a music file; 70 is a folder).
const CD_TRACK_ITEM = 84;

// The volume of the stick that a deviceId names (the ids of TimedSbn_ConnectionStatus), or an error.
function volumeOfDevice(deviceId) {
    for (const socket of usbPorts.SOCKETS) {
        const device = usbPorts.deviceOf(socket);
        if (device && device.deviceId === deviceId) {
            return usbPorts.getState().sockets[socket].volume;
        }
    }
    throw new Error(`no USB device ${deviceId}`);
}

module.exports = {
    // The disc unit (cd/js/cdApp.js: _getTrackListCallbackFn at 1515 and _addItemsToList at 1555). The
    // list of an audio disc is flat: `Track n` for each track (the GUI shows its own "Track n" text for
    // an audio CD, the name only has to be not empty). Items are counted from 0; the request asks for a
    // chunk (index, itemsCount). No disc is an error reply: the GUI logs it and shows an empty list.
    cd: {
        GetFolderContents_Req: (params) => {
            const start = Math.max(0, Number(params && params.index) || 0);
            const count = Math.max(0, Number(params && params.itemsCount) || 0);
            // A data disc: the folders of the folder that the list shows, then its files.
            const listing = discDrive.browseList(start, count);
            if (listing) {
                return {
                    itemList: { item_List: listing.items },
                    listSize: listing.items.length,
                    totalItemsInFolder: listing.total
                };
            }
            const total = discDrive.getState().trackCount;
            if (!discDrive.hasDisc() || total === 0) {
                throw new Error('no disc');
            }
            const items = [];
            for (let index = start; index < Math.min(total, start + count); index += 1) {
                items.push({
                    item_Index: index,
                    item_Type: CD_TRACK_ITEM,
                    item_Name: `Track ${index + 1}`
                });
            }
            return {
                itemList: { item_List: items },
                listSize: items.length,
                totalItemsInFolder: total
            };
        }
    },
    // The message service (notifications, preset replies of SMS and email)
    msg: {
        // systemApp.js:2286-2296 and syssettingsApp.js:4467-4472: status 100 is success, connection is the handle
        Connect: () => ({ status: 100, connection: MSG_CONNECTION }),
        // The callbacks read nothing (systemApp.js:2404 passes an empty function)
        Disconnect: () => ({}),
        // systemApp.js:2298-2365: status 107 is "empty list", the notification list shows nothing
        GetNewMessagesList: () => ({ status: 107 }),
        // syssettingsApp.js:4503-4506 and 5236-5240: list.presetMessages and list.presetMessagesCount
        GetPresetMessageList: () => ({ list: { presetMessagesCount: 0, presetMessages: [] } })
    },
    // Favorites (favorites/js/favoritesApp.js, _handleAppSdkResponse from line 2670)
    fav: {
        // params.return_category is the category of the request, favList.arr_fav the items
        GetFavoriteList: (params) => ({
            return_category: params && params.category,
            favList: { arr_fav: [] }
        })
    },
    navifav: {
        // _GetAppSDKResponseForListCallback (2631) and _handleAppSdkResponse (2674)
        GetFavoriteList: () => ({ FavoriteList: { favoriteList: [], count: 0 } }),
        // _GetAppSDKResponseForCountCallback (2135)
        GetFavoritesCount: () => ({ count: 0 })
    },
    // USB media (usbaudio/js/usbaudioApp.js): the media service (usbms) lists the plugged stick that
    // `deviceId` names (1 is USB_A, 2 is USB_B; services/usbBrowse.js). A device that is not plugged, a
    // filter the service does not know and a folder it does not have are errors; the GUI answers an
    // error with the event SelectRootFolder.
    usbms: {
        // _requestList (4696) and _appsdkGetFolderItems (4729): { browseContext: { deviceId, filterList:
        // { filter: [one filter] }, offset, count } }; the callbacks (_appsdkCallback 4846,
        // _getItemsCallback 4925, the counting ones) read totalCount and itemList [{ itemName, itemId,
        // itemType }]
        BrowseContext: (params) => {
            const { browseContext } = params;
            return {
                browseContextReply: usbBrowse.browse(
                    volumeOfDevice(browseContext.deviceId),
                    browseContext.filterList.filter[0],
                    browseContext.offset,
                    browseContext.count
                )
            };
        },
        // _requestLetterIndexing (4774) and _letterIndexingCallback (4892): getAlphabetReply.item is the
        // list of { letter, index } (index -1: no name starts with the letter)
        GetAlphabet: (params) => {
            const { getAlphabet } = params;
            return {
                getAlphabetReply: {
                    item: usbBrowse.alphabet(
                        volumeOfDevice(getAlphabet.deviceId),
                        getAlphabet.filterList.filter[0]
                    )
                }
            };
        },
        // _appsdkGetCurrentFolderItems (4796) and _getFolderItemsCallback (4960): result 0 and the parent
        // and the name of the folder `itemId`
        GetBrowseFolderInfo: (params) => {
            const { getBrowseFolderInfo } = params;
            return {
                getBrowseFolderInfoReply: usbBrowse.folderInfo(
                    volumeOfDevice(getBrowseFolderInfo.deviceId),
                    getBrowseFolderInfo.itemId
                )
            };
        }
    }
};
