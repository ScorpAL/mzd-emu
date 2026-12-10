const logger = require('../logger');

// Answers the GUI's APPSDK requests (port 2800, subprotocol ihu-appsdk-protocol). A service here
// is an object of methods, one per request the GUI sends (see services.js):
//   services = { msg: { Connect(params) { return { ...reply params } } } }
//
// Frames (jci/gui/framework/js/Websockets.js, sendAppsdkMsg; GuiFramework.js, routeAppsdkMsg).
// Unlike DBAPI they are flat, without a msgContent envelope:
//   request  { msgType: 'method', serviceName, methodName, reqId, params }
//   reply    { msgType: 'methodResponse', serviceName, methodName, reqId, params }
//   error    { msgType: 'methodErrorResponse', serviceName, methodName, reqId, errorType }
// The GUI finds its callback by serviceName + methodName + reqId (a request nobody answers is
// dropped after 60 s), and the apps log errorType of an error frame.

// errorType of the error frame for a request that no service method answers: the text is the
// emulator's choice (EC 8).
const UNKNOWN_METHOD = 'unknown method';

function createAppsdkHandler(services) {
    return function handleAppsdkRequest(ws, data) {
        if (
            !data ||
            data.msgType !== 'method' ||
            typeof data.serviceName !== 'string' ||
            typeof data.methodName !== 'string' ||
            data.reqId === undefined
        ) {
            logger.warn('appsdk', 'Ignored a frame that is no method request');
            return;
        }
        const { serviceName, methodName, reqId } = data;
        let reply = { msgType: 'methodErrorResponse', errorType: UNKNOWN_METHOD };
        if (
            Object.hasOwn(services, serviceName) &&
            Object.hasOwn(services[serviceName], methodName)
        ) {
            logger.debug('appsdk', 'Request %s.%s reqId=%s', serviceName, methodName, reqId);
            try {
                reply = {
                    msgType: 'methodResponse',
                    params: services[serviceName][methodName](data.params)
                };
            } catch (error) {
                logger.error('appsdk', '%s.%s failed: %s', serviceName, methodName, error.stack);
                reply = { msgType: 'methodErrorResponse', errorType: 'method failed' };
            }
        } else {
            logger.warn(
                'appsdk',
                'No service method %s.%s (reqId=%s)',
                serviceName,
                methodName,
                reqId
            );
        }
        ws.send(JSON.stringify({ ...reply, serviceName, methodName, reqId }));
    };
}

module.exports = { createAppsdkHandler, UNKNOWN_METHOD };
