const logger = require('../logger');

// Answers the GUI's DBAPI requests (port 2766, subprotocol ihu-dbapi-protocol). The firmware's
// DBAPI is a set of plugins (libdbapi<name>.so); a plugin here is an object of methods, one per
// request the GUI sends:
//   plugins = { radio: { FmStationList(params) { return { ...reply params } } } }
//
// Frames (jci/gui/framework/js/Websockets.js, sendDbapiMsg; GuiFramework.js, routeDbapiMsg):
//   request  { msgType: 'method', msgContent: { api, methodName, reqId, params } }
//   reply    { msgType: 'methodResponse', msgContent: { api, methodName, reqId, params } }
// The reply must carry the api, methodName and reqId of the request: the GUI finds its callback
// by api + methodName + reqId (a request nobody answers is dropped after 60 s). The GUI routes
// nothing but "methodResponse".

// The reply for a request that no plugin method answers: the GUI has no error frame for DBAPI, so
// the error travels in the params. The keys are the ones the success replies of the radio plugin
// have (eCode, eStr); the value and the text are the emulator's choice (EC 8).
const UNKNOWN_METHOD = { eCode: 1, eStr: 'unknown method' };

function createDbapiHandler(plugins) {
    return function handleDbapiRequest(ws, data) {
        const content = data && data.msgContent;
        if (
            !data ||
            data.msgType !== 'method' ||
            !content ||
            typeof content.api !== 'string' ||
            typeof content.methodName !== 'string' ||
            content.reqId === undefined
        ) {
            logger.warn('dbapi', 'Ignored a frame that is no method request');
            return;
        }
        const { api, methodName, reqId } = content;
        let params = UNKNOWN_METHOD;
        if (Object.hasOwn(plugins, api) && Object.hasOwn(plugins[api], methodName)) {
            logger.debug('dbapi', 'Request %s.%s reqId=%s', api, methodName, reqId);
            try {
                params = plugins[api][methodName](content.params);
            } catch (error) {
                logger.error('dbapi', '%s.%s failed: %s', api, methodName, error.stack);
                params = { eCode: 1, eStr: 'method failed' };
            }
        } else {
            logger.warn('dbapi', 'No plugin method %s.%s (reqId=%s)', api, methodName, reqId);
        }
        ws.send(
            JSON.stringify({
                msgType: 'methodResponse',
                msgContent: { api, methodName, reqId, params }
            })
        );
    };
}

module.exports = { createDbapiHandler, UNKNOWN_METHOD };
