"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.shutterDownLate = shutterDownLate;
const schedule = __importStar(require("node-schedule"));
const shutterAlarm_1 = require("./shutterAlarm");
const setShutter_1 = require("./setShutter");
const windowLevel_1 = require("./windowLevel");
async function shutterDownLate(adapter, shutterSettings) {
    try {
        if (adapter.config.LateAllDown) {
            const driveDelayDownLiving = adapter.config.driveDelayUpLiving != 0 ? adapter.config.driveDelayUpLiving * 1000 : 20;
            const downTimeLate = adapter.config.LateAllDownTime.split(':');
            adapter.log.debug(`late down at ${adapter.config.LateAllDownTime}`);
            schedule.cancelJob('shutterDownLate');
            const downLate = schedule.scheduleJob('shutterDownLate', `${downTimeLate[1]} ${downTimeLate[0]} * * *`, async function () {
                if (shutterSettings) {
                    const resEnabled = shutterSettings.filter((d) => d.enabled === true || d.enabled === 'true'); // Filter enabled
                    const resLateDown = resEnabled.filter((d) => d.LateDown === true); // Filter late down
                    for (let i = 0; i < resLateDown.length; i++) {
                        for (let s = 0; s < shutterSettings.length; s++) {
                            if (shutterSettings[s].shutterName == resLateDown[i].shutterName) {
                                let targetLevel2Set = parseFloat(String(shutterSettings[s].heightDown));
                                let downAction = 'down';
                                const pendingAlarm = await (0, shutterAlarm_1.checkPendingAlarm)(adapter, shutterSettings[s]);
                                const statusAlarmFrost = await (0, shutterAlarm_1.checkFrostAlarm)(adapter, shutterSettings[s]);
                                // save current required position to alarmtrigger before overwriting
                                shutterSettings[s].alarmTriggerLevel = targetLevel2Set;
                                shutterSettings[s].alarmTriggerAction = downAction;
                                // overwrite target position and downAction if frost alarm is set.
                                if (statusAlarmFrost == true && shutterSettings[s].enableAlarmFrost == true) {
                                    targetLevel2Set = parseFloat(String(adapter.config.alarmFrostLevel));
                                    downAction = 'frost';
                                }
                                if (pendingAlarm == false) {
                                    const nameDevice = shutterSettings[s].shutterName.replace(/[.;, ]/g, '_');
                                    // window / door contact: like the other down drives, an open window blocks the drive
                                    // unless the lockout protection allows it (autoDrive) - see shutterDownLiving
                                    const _triggerState = shutterSettings[s].triggerID != '' ? await adapter.getForeignStateAsync(shutterSettings[s].triggerID).catch((e) => adapter.log.warn(e)) : null;
                                    const mustValue = (`${shutterSettings[s].triggerState}`);
                                    const mustValueTilted = shutterSettings[s].triggerStateTilted == 'none' ? (`${shutterSettings[s].triggerState}`) : (`${shutterSettings[s].triggerStateTilted}`);
                                    const currentValue = _triggerState?.val !== null && _triggerState?.val !== undefined ? (`${_triggerState.val}`) : '';
                                    const windowOpen = shutterSettings[s].triggerID != '' &&
                                        currentValue !== mustValue &&
                                        currentValue !== mustValueTilted;
                                    if (windowOpen &&
                                        (shutterSettings[s].autoDrive == 'onlyUp' || shutterSettings[s].autoDrive == 'off')) {
                                        if (shutterSettings[s].driveAfterClose == true) {
                                            shutterSettings[s].triggerHeight = targetLevel2Set;
                                            shutterSettings[s].triggerAction = downAction;
                                            adapter.log.info(`#26 Will close ID: ${shutterSettings[s].shutterName} value: ${targetLevel2Set}% after the window has been closed`);
                                            adapter.log.debug(`save new trigger height: ${shutterSettings[s].triggerHeight}%`);
                                            adapter.log.debug(`save new trigger action: ${shutterSettings[s].triggerAction}`);
                                        }
                                        else {
                                            adapter.log.info(`Down Late not moving ${shutterSettings[s].shutterName}: window / door is open`);
                                        }
                                        continue;
                                    }
                                    shutterSettings[s].currentHeight = targetLevel2Set;
                                    shutterSettings[s].currentAction = downAction;
                                    shutterSettings[s].lastAutoAction = 'Down_Late';
                                    shutterSettings[s].triggerHeight = targetLevel2Set; // reset Trigger
                                    shutterSettings[s].triggerAction = downAction; // reset Trigger
                                    await (0, setShutter_1.setShutterState)(adapter, shutterSettings, shutterSettings[s], targetLevel2Set, nameDevice, 'Down Late #25');
                                    adapter.log.debug(`last automatic Action for ${shutterSettings[s].shutterName}: ${shutterSettings[s].lastAutoAction}`);
                                    adapter.log.debug(`save current height: ${shutterSettings[s].currentHeight}%` + ` from ${shutterSettings[s].shutterName}`);
                                    // the shutter is closed first and only then moved to the ventilation height
                                    (0, windowLevel_1.driveWindowLevel)(adapter, shutterSettings, shutterSettings[s], targetLevel2Set, downAction, nameDevice)
                                        .catch((e) => adapter.log.warn(`#driveWindowLevel: ${e}`));
                                    await adapter.delay(driveDelayDownLiving);
                                }
                                else {
                                    adapter.log.info(`Down Late not moving now due to active alarm: ${shutterSettings[s].shutterName} value: ${targetLevel2Set}%`);
                                }
                            }
                        }
                    }
                    return (shutterSettings);
                }
            });
        }
    }
    catch (e) {
        adapter.log.error(`exception catch shutterDownLate [${e}]`);
    }
}
//# sourceMappingURL=shutterDownLate.js.map