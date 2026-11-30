const logger = require('../logger');
const settings = require('../mmui/services/settings');

const SEEDED_MESSAGES = [
    {
        id: 1,
        sender: 'Express Delivery',
        name: 'Express Delivery',
        senderPhotoPath: '',
        datetime: 1732440300,
        status: 2,
        body: 'Your package PKG92837410 will be delivered today. Use pickup code: 482910.',
        readStatus: 'READ',
        messageType: 'SMS'
    },
    {
        id: 2,
        sender: 'Bob Smith',
        name: 'Bob Smith',
        senderPhotoPath: '',
        datetime: 1732436700,
        status: 1,
        body: 'Hey, are we still meeting today at 5 PM?',
        readStatus: 'UNREAD',
        messageType: 'SMS'
    }
];

const PRESET_MESSAGES = [
    { id: 1, text: 'I will be there in 5 minutes.' },
    { id: 2, text: 'I will call you back later.' },
    { id: 3, text: 'I am driving right now.' },
    { id: 4, text: 'Please call me when you can.' }
];

const PRESET_TEXTS = PRESET_MESSAGES.map((m) => m.text);

const SEEDED_RADIO_FAVORITES = [
    {
        id: 1,
        type: 1,
        name: '88.5 Jazz 24/7',
        stationName: 'Jazz 24/7',
        relayName: '',
        frequency: '88.5',
        image: '',
        isDisabled: false
    },
    {
        id: 2,
        type: 1,
        name: '95.3 Rock Classics',
        stationName: 'Rock Classics',
        relayName: '',
        frequency: '95.3',
        image: '',
        isDisabled: false
    },
    {
        id: 3,
        type: 1,
        name: '100.5 Top 40 Hits',
        stationName: 'Top 40 Hits',
        relayName: '',
        frequency: '100.5',
        image: '',
        isDisabled: false
    }
];

const SEEDED_COMM_FAVORITES = [
    {
        id: 101,
        type: 0,
        name: 'Alice Johnson',
        number: '555-0101',
        category: 1002,
        image: '',
        isDisabled: false
    },
    {
        id: 102,
        type: 0,
        name: 'Bob Smith',
        number: '555-0123',
        category: 1002,
        image: '',
        isDisabled: false
    },
    {
        id: 103,
        type: 0,
        name: 'Carol Williams',
        number: '555-0145',
        category: 1002,
        image: '',
        isDisabled: false
    }
];

let activeMessages = SEEDED_MESSAGES.map((m) => ({ ...m }));
let activeRadioFavorites = SEEDED_RADIO_FAVORITES.map((f) => ({ ...f }));
let activeCommFavorites = SEEDED_COMM_FAVORITES.map((f) => ({ ...f }));
let nextRadioFavId = 4;

function getRadioFavorites() {
    return settings.HARDWARE_CONFIG.fmRadioData === 'On' ? activeRadioFavorites : [];
}

function getCommFavorites() {
    return settings.HARDWARE_CONFIG.contactsData === 'On' ? activeCommFavorites : [];
}

function addRadioFavorite(stationName, freq) {
    const freqStr = typeof freq === 'number' ? freq.toFixed(1) : String(freq || '95.3');
    const displayName = stationName ? `${freqStr} ${stationName}` : freqStr;
    const fav = {
        id: nextRadioFavId++,
        type: 1,
        name: displayName,
        stationName: stationName || '',
        relayName: '',
        frequency: freqStr,
        image: '',
        isDisabled: false
    };
    activeRadioFavorites.push(fav);
    return fav;
}

function deleteFavorite(tab, favId) {
    if (tab === 'Radio') {
        const before = activeRadioFavorites.length;
        activeRadioFavorites = activeRadioFavorites.filter((f) => f.id !== favId);
        return activeRadioFavorites.length !== before;
    }
    if (tab === 'Communication') {
        const before = activeCommFavorites.length;
        activeCommFavorites = activeCommFavorites.filter((f) => f.id !== favId);
        return activeCommFavorites.length !== before;
    }
    return false;
}

function resetFavorites() {
    activeRadioFavorites = SEEDED_RADIO_FAVORITES.map((f) => ({ ...f }));
    activeCommFavorites = SEEDED_COMM_FAVORITES.map((f) => ({ ...f }));
    nextRadioFavId = 4;
}

function getMessagesList() {
    return settings.HARDWARE_CONFIG.smsData === 'On' ? activeMessages : [];
}

function deleteMessage(id) {
    const before = activeMessages.length;
    activeMessages = activeMessages.filter((m) => m.id !== id);
    return activeMessages.length !== before;
}

function resetMessages() {
    activeMessages = SEEDED_MESSAGES.map((m) => ({ ...m }));
}

function updatePresetMessage(msgIndex, newText) {
    const index = msgIndex - 1;
    if (index >= 0 && index < PRESET_MESSAGES.length) {
        PRESET_MESSAGES[index].text = newText;
        PRESET_TEXTS[index] = newText;
    }
}

function handleMessage(ws, data) {
    const content = data.msgContent || data;
    if (!content || typeof content !== 'object') {
        return;
    }

    const { serviceName, methodName, reqId, params } = content;
    let responseParams = { status: 100, eCode: 0 };

    if (serviceName === 'msg') {
        if (methodName === 'Connect') {
            responseParams = {
                status: 100,
                connection: 1
            };
        } else if (methodName === 'GetMessageList') {
            const messages = getMessagesList();
            responseParams = {
                status: 100,
                message_list: {
                    totalMessagesCount: messages.length,
                    newMessagesAvailable: false,
                    messages: messages
                },
                totalCount: messages.length,
                count: messages.length,
                offset: 0,
                messageList: messages
            };
        } else if (methodName === 'GetPresetMessageList') {
            responseParams = {
                status: 100,
                list: {
                    presetMessagesCount: PRESET_TEXTS.length,
                    presetMessages: PRESET_TEXTS
                },
                presetMessagesCount: PRESET_TEXTS.length,
                presetMessages: PRESET_TEXTS
            };
        }
    } else if (serviceName === 'fav') {
        if (methodName === 'GetFavoriteList') {
            const category = params && params.category !== undefined ? params.category : 0;
            const list = category === 1 ? getCommFavorites() : getRadioFavorites();
            responseParams = {
                status: 100,
                return_category: category,
                favList: {
                    arr_fav: list
                }
            };
        } else if (methodName === 'GetFavoriteContactDetail') {
            const favId = params && params.favId;
            const fav = activeCommFavorites.find((f) => f.id === favId) || activeCommFavorites[0];
            responseParams = fav
                ? {
                      status: 100,
                      return_displayName: fav.name,
                      return_companyName: '',
                      return_image: fav.image || '',
                      favCommNum: {
                          arr_favComm: [{ number: fav.number, category: fav.category || 1002 }]
                      }
                  }
                : { status: 100, return_displayName: '', return_companyName: '', return_image: '' };
        }
    } else if (serviceName === 'navifav') {
        if (methodName === 'GetFavoritesCount') {
            responseParams = { status: 100, count: 0 };
        } else if (methodName === 'GetFavoriteList') {
            responseParams = {
                status: 100,
                FavoriteList: { count: 0, favoriteList: [] }
            };
        }
    }

    const response = {
        msgType: 'methodResponse',
        serviceName: serviceName,
        methodName: methodName,
        reqId: reqId,
        params: responseParams
    };

    try {
        ws.send(JSON.stringify(response));
        logger.debug(
            'appsdk',
            'Sent methodResponse for %s.%s (reqId=%s)',
            serviceName,
            methodName,
            reqId
        );
    } catch (err) {
        logger.error('appsdk', 'Failed to send methodResponse: %s', err.message);
    }
}

module.exports = {
    handleMessage,
    getMessagesList,
    deleteMessage,
    resetMessages,
    getRadioFavorites,
    getCommFavorites,
    addRadioFavorite,
    deleteFavorite,
    resetFavorites,
    SEEDED_MESSAGES,
    PRESET_MESSAGES,
    SEEDED_RADIO_FAVORITES,
    SEEDED_COMM_FAVORITES,
    updatePresetMessage
};
