'use strict';

const { expect } = require('chai');
const { getSlatTarget } = require('../../build/lib/slatControl.js');
const { setShutterState } = require('../../build/lib/setShutter.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Adapter mock: `states` holds the foreign states, every write is collected in `writes`.
 *
 * @param {object} states foreign states by ID
 */
function adapterMock(states) {
    const writes = [];
    return {
        writes,
        config: { shutterStateRound: 1 },
        log: { info: () => { }, debug: () => { }, warn: () => { }, error: () => { } },
        delay: wait,
        async getForeignStateAsync(id) {
            return states[id] || null;
        },
        async setForeignStateAsync(id, val) {
            writes.push([id, val]);
        },
        async setStateAsync() { },
    };
}

let count = 0;
/**
 * @param {object} [changes] settings that differ from the default
 * @returns {object} shutter with slats, every shutter has its own IDs
 */
function shutter(changes) {
    const n = ++count;
    return {
        shutterName: `S${n}`,
        name: `dev.${n}.target`,
        heightCurrentId: `dev.${n}.current`,
        slatId: `dev.${n}.slat`,
        slatEnabled: true,
        slatHeightUp: '100',
        slatHeightDown: '0',
        slatHeightDownSun: '45',
        heightWaitTimeout: '100',
        slatWaitTimeout: '1000',
        slatWaitInterval: '100',
        currentAction: 'down',
        currentHeight: 0,
        ...changes,
    };
}

describe('slat control', function () {
    this.timeout(10000);

    it('selects the slat position by the current action', () => {
        const target = (currentAction) => getSlatTarget(shutter({ currentAction }));
        expect(target('up')).to.equal(100);
        for (const action of ['sunProtect', 'OpenInSunProtect', 'manu_sunProtect']) {
            expect(target(action), action).to.equal(45);
        }
        for (const action of ['down', 'middle', 'Xmas', 'frost', 'triggered', 'Manu_Mode', 'none']) {
            expect(target(action), action).to.equal(0);
        }
        expect(getSlatTarget(shutter({ slatHeightDown: '' }))).to.equal(null);
        expect(getSlatTarget(shutter({ slatHeightDown: 0 }))).to.equal(0);
    });

    it('sets the slats only after the shutter has reached its level and does not block the caller', async () => {
        const s = shutter();
        const states = { [s.heightCurrentId]: { val: 100, ack: true }, [s.slatId]: { val: 100, ack: true } };
        const adapter = adapterMock(states);

        await setShutterState(adapter, [s], s, 0, s.shutterName, 'test');
        expect(adapter.writes).to.deep.equal([[s.name, 0]]);

        await wait(250);
        expect(adapter.writes).to.have.length(1);

        states[s.heightCurrentId] = { val: 1, ack: true }; // tolerance 1 %
        await wait(250);
        expect(adapter.writes).to.deep.equal([[s.name, 0], [s.slatId, 0]]);
    });

    it('drops the outdated slat position when the shutter gets a new command while driving', async () => {
        const s = shutter();
        const states = { [s.heightCurrentId]: { val: 50, ack: true }, [s.slatId]: { val: 50, ack: true } };
        const adapter = adapterMock(states);

        await setShutterState(adapter, [s], s, 0, s.shutterName, 'test');
        await wait(150);
        s.currentAction = 'up';
        await setShutterState(adapter, [s], s, 100, s.shutterName, 'test');

        states[s.heightCurrentId] = { val: 0, ack: true }; // passes the old target
        await wait(250);
        states[s.heightCurrentId] = { val: 100, ack: true };
        await wait(250);
        expect(adapter.writes.filter(([id]) => id === s.slatId)).to.deep.equal([[s.slatId, 100]]);
    });

    it('waits for the acknowledgement of the previous slat command, but not longer than the timeout', async () => {
        const s = shutter({ heightCurrentId: '', slatWaitTimeout: '300' });
        const adapter = adapterMock({ [s.slatId]: { val: 100, ack: false } });

        await setShutterState(adapter, [s], s, 0, s.shutterName, 'test');
        await wait(150);
        expect(adapter.writes).to.have.length(1);
        await wait(500);
        expect(adapter.writes[1]).to.deep.equal([s.slatId, 0]);
    });

    it('several shutters do not influence each other', async () => {
        const [a, b] = [shutter(), shutter({ currentAction: 'sunProtect' })];
        const adapter = adapterMock({ [a.heightCurrentId]: { val: 0 }, [b.heightCurrentId]: { val: 30 } });

        await setShutterState(adapter, [a, b], a, 0, a.shutterName, 'test');
        await setShutterState(adapter, [a, b], b, 30, b.shutterName, 'test');
        await wait(100);
        expect(adapter.writes).to.have.deep.members([[a.name, 0], [b.name, 30], [a.slatId, 0], [b.slatId, 45]]);
    });

    it('does nothing without slat control', async () => {
        for (const changes of [{ slatEnabled: false }, { slatEnabled: undefined }, { slatId: '' }]) {
            const s = shutter({ heightCurrentId: '', ...changes });
            const adapter = adapterMock({});
            await setShutterState(adapter, [s], s, 0, s.shutterName, 'test');
            await wait(50);
            expect(adapter.writes).to.deep.equal([[s.name, 0]]);
        }
    });
});
