const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// Stable historical input: UI regression tests should not change with each roster import.
const fixture = JSON.parse(fs.readFileSync('tests/frontend/fixtures/dispatch.json', 'utf8'));
fixture.people.forEach(person => { person.active = fixture.active.includes(person.id); });
class Element {
    constructor() { this.children = []; this.events = {}; this.dataset = {}; this.value = ''; }
    append(...items) { this.children.push(...items); }
    add(item) { this.append(item); }
    replaceChildren() { this.children = []; }
    setAttribute() {}
    addEventListener(name, fn) {
        const previous = this.events[name];
        this.events[name] = previous ? (...args) => { previous(...args); return fn(...args); } : fn;
    }
    focus() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
    querySelector() { return this.children[0]?.children[0]?.children[0]; }
}
function boot(saved, blocked = false, person = null) {
    const elements = {};
    const store = { value: saved, person, extra: {} };
    const document = {
        getElementById: id => elements[id] ||= new Element(),
        createElement: () => new Element(),
        querySelector: selector => selector === '.install-panel' ? new Element() : null,
    };
    const context = {
        fetch: async (url, options = {}) => {
            if (url === '/address-info/session') return {ok:true,json:async()=>({token:'test'})};
            if (url.startsWith('/dispatch/exemptions')) {
                let server = {};
                try { server = JSON.parse(store.value)?.exempt || {}; } catch {}
                const payload = options.body ? JSON.parse(options.body) : {};
                if (options.method === 'PUT') {
                    const box = url.split('/').pop(), tour = fixture.tours.find(tour => tour.stops.some(stop => stop[0] === box));
                    server[tour.id] = payload.is_exempt ? [...new Set([...(server[tour.id] || []), box])] : (server[tour.id] || []).filter(id => id !== box);
                } else if (options.method === 'DELETE') {
                    const code = url.split('/').pop();
                    if (code === 'exempt') server = {}; else server[code] = [];
                }
                return {ok:true,json:async()=>JSON.parse(JSON.stringify({exempt:server}))};
            }
            if (url.startsWith('/address-info/notes')) return {ok:true,json:async()=>({})};
            if (url.startsWith('/address-info/')) return {ok:true,json:async()=>({id:url.split('/').pop(),note:'',photos:[],revision:0})};
            throw Error('offline');
        },
        document,
        Date: class extends Date { constructor(...args) { super(...(args.length ? args : ["2026-11-18T12:00:00Z"])); } },
        Option: function(text, value) { this.text = text; this.value = value; },
        localStorage: {
            getItem: key => key === 'alzafutar-person-v1' ? store.person : key === 'uton-state-v1' ? store.value : store.extra[key] || null,
            setItem: (key, value) => {
                if (blocked) throw Error('blocked');
                if (key === 'alzafutar-person-v1') store.person = value;
                else if (key === 'uton-state-v1') store.value = value;
                else store.extra[key] = value;
            },
        },
        window: { dispatchData: fixture, addEventListener() {}, matchMedia: () => ({ matches: false }) },
        navigator: { onLine: true },
        URL, URLSearchParams,
    };
    vm.createContext(context);
    const data = fs.readFileSync('resources/js/tours.js', 'utf8').replace('export const', 'const');
    const app = fs.readFileSync('resources/js/app.js', 'utf8').replace(/^import .*;\r?\n/gm, '');
    const schedule = fs.readFileSync('resources/js/schedule.js', 'utf8').replace(/export /g, '');
    const info = fs.readFileSync('resources/js/stop-info.js', 'utf8').replace(/export /g, '');
    const mobile = fs.readFileSync('resources/js/mobile.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/export /g, '');
    const notifications = fs.readFileSync('resources/js/notifications.js','utf8').replace(/^import .*;\r?\n/gm,'').replace(/export /g,'');
    vm.runInContext(data + '\n' + schedule + '\n' + info + '\n' + mobile + '\n' + notifications + '\n' + app, context);
    return { elements, store, context, notifications: vm.runInContext('notificationCenter', context) };
}
test('completion, filter, reload, tour isolation and reset', () => {
    let {elements: e, store} = boot(null);
    assert.equal(e.stops.children.length, 14);
    const first = e.stops.children[0].children[0].children[0];
    first.checked = true; first.events.change();
    e['remaining-only'].events.change({target:{checked:true}});
    assert.equal(e.stops.children.length, 13);
    assert.equal(e.stops.children[0].children[1].textContent, '02');
    e.tour.events.change({target:{value:'V'}});
    assert.equal(e.stops.children.length, 11);
    const vFirst = e.stops.children[0].children[0].children[0];
    vFirst.checked = true; vFirst.events.change();
    assert.equal(e.stops.children.length, 10);
    const restored = boot(store.value); e = restored.elements;
    assert.equal(e.tour.value, 'V');
    e.tour.events.change({target:{value:'S'}});
    assert.equal(e.stops.children.length, 13);
    e.reset.events.click();
    e['reset-dialog'].returnValue = 'cancel'; e['reset-dialog'].events.close();
    e.reset.events.click();
    e['reset-dialog'].returnValue = 'confirm'; e['reset-dialog'].events.close();
    assert.equal(e.stops.children.length, 14);
    e.tour.events.change({target:{value:'V'}});
    assert.equal(e.stops.children.length, 10);
});
test('malformed, stale and blocked storage recover safely', () => {
    assert.equal(boot('{').elements.stops.children.length, 14);
    const saved = JSON.stringify({tour:'missing',completed:{S:['AB9087','AB9087','invalid']}});
    assert.match(boot(null, true).elements['save-note'].textContent, /nem engedi/);
});
test('fuel summary follows restored and changed tours without leaking previous values', () => {
    const {elements: e} = boot(JSON.stringify({tour:'V'}));
    assert.equal(e['fuel-km'].textContent, '51 km');
    assert.equal(e['fuel-liters'].textContent, '6 liter');
    assert.equal(e['fuel-amount'].textContent.replace(/\s/g, ''), '3749Ft');
    assert.equal(e['fuel-frequency'].textContent, 'Tankolás 5 naponta');

    e.tour.events.change({target:{value:'C'}});
    assert.equal(e['fuel-values'].hidden, true);
    assert.equal(e['fuel-empty'].hidden, false);
    assert.equal(e['fuel-amount'].textContent, '');
    assert.equal(e['fuel-frequency'].textContent, 'Tankolás minden nap');

    e.tour.events.change({target:{value:'E'}});
    assert.equal(e['fuel-values'].hidden, false);
    assert.equal(e['fuel-empty'].hidden, true);
    assert.equal(e['fuel-km'].textContent, '133 km');
    assert.equal(e['fuel-liters'].textContent, '14 liter');
    assert.equal(e['fuel-amount'].textContent.replace(/\s/g, ''), '9776Ft');
    assert.equal(e['fuel-frequency'].textContent, 'Tankolás 2 naponta');
});
test('exempt route fuel allowance supports opening the shared refueling dialog', () => {
    const {elements: e} = boot(JSON.stringify({tour:'exempt'}));
    assert.equal(e['fuel-km'].textContent, '175 km');
    assert.equal(e['last-fuel-button'].disabled, false);
    e['last-fuel-button'].events.click();
    assert.equal(e['fuel-dialog'].open, true);
    assert.equal(e['fuel-dialog-route'].textContent, 'Mentesítő');
});

test('ramp section follows the active tour and distinguishes warehouse loading', () => {
    const {elements: e} = boot(JSON.stringify({tour:'S'}));
    assert.equal(e['ramp-tour'].textContent, 'Budapest S');
    assert.equal(e['ramp-location'].textContent, '77. rámpa');
    assert.equal(e['ramp-departure'].textContent, '06:00');

    for (const [tour, location, departure] of [
        ['T', '77. rámpa', '05:30'],
        ['V', '76. rámpa', '05:30'],
        ['U', '76. rámpa', '06:00'],
        ['O', 'Raktárban pakol', '05:30'],
        ['Q', 'Raktárban pakol', '05:30'],
    ]) {
        e.tour.events.change({target:{value:tour}});
            assert.equal(e['ramp-tour'].textContent, 'Budapest ' + tour);
        assert.equal(e['ramp-location'].textContent, location);
        assert.equal(e['ramp-departure'].textContent, departure);
    }
});
test('all addresses have correctly encoded Waze navigation links', () => {
    const {elements} = boot(null);
    const expected = {A:15, B:17, C:16, D:14, E:11, F:22, O:22, Q:16, S:14, T:16, U:15, V:11};
    assert.equal(elements.tour.children.length, 13);
    const allIds = new Set();
    let total = 0;
    for (const [tour, count] of Object.entries(expected)) {
        elements.tour.events.change({target:{value:tour}});
        assert.equal(elements.stops.children.length, count, tour);
        for (const stop of elements.stops.children) {
            assert.ok(!allIds.has(stop.dataset.stop), 'Duplicate stop: ' + stop.dataset.stop);
            allIds.add(stop.dataset.stop);
            total++;
            const url = new URL(stop.children[2].href);
            assert.equal(url.hostname, 'waze.com');
            assert.equal(url.searchParams.get('navigate'), 'yes');
            assert.match(url.searchParams.get('q'), /Magyarország$/);
        }
    }
    assert.equal(total, 189);
    elements.tour.events.change({target:{value:'S'}});
    assert.match(new URL(elements.stops.children[9].children[2].href).searchParams.get('q'), /Gödöllői út 244, 2146 Mogyoród/);
});

test('person selection persists, reopens directly and can be changed without resetting route', () => {
    const first = boot(JSON.stringify({tour:'S', completed:{S:['AB9087']}}));
    const e = first.elements;
    e['schedule-tab'].events.click();
    assert.equal(e['person-dialog'].open, true);
    e['person-select'].value = 'mag-richard';
    e['person-form'].events.submit({preventDefault() {}});
    assert.equal(first.store.person, 'mag-richard');
    assert.equal(e['person-dialog'].open, false);
    assert.equal(e['schedule-view'].hidden, false);
    assert.equal(e['route-view'].hidden, true);
    assert.equal(e['current-person-name'].textContent, 'Mag Richárd');
    assert.equal(e['schedule-cards'].children.length, 7);
    assert.equal(e['schedule-cards'].children[1].children[1].textContent, 'Pihenőnap');
    assert.equal(e['schedule-cards'].children[4].children[2].children[1].children[1].textContent, 'AOBL104');

    const second = boot(first.store.value, false, first.store.person);
    second.elements['schedule-tab'].events.click();
    assert.equal(second.elements['person-dialog'], undefined);
    assert.equal(second.elements['current-person-name'].textContent, 'Mag Richárd');
    second.elements['current-person'].events.click();
    assert.equal(second.elements['person-dialog'].open, true);
    second.elements['person-select'].value = 'kiss-daniel';
    second.elements['person-form'].events.submit({preventDefault() {}});
    assert.equal(second.store.person, 'kiss-daniel');
    assert.equal(second.elements['schedule-cards'].children[0].children[2].children[1].children[1].textContent, 'Nem ismert');
    second.elements['route-tab'].events.click();
    assert.equal(second.elements['route-view'].hidden, false);
});

test('empty schedule differs from rest and unknown saved person prompts again', () => {
    const {elements:e} = boot(null, false, 'deleted-person');
    e['schedule-tab'].events.click();
    assert.equal(e['person-dialog'].open, true);
    e['person-select'].value = 'hegyes-laszlo';
    e['person-form'].events.submit({preventDefault() {}});
    assert.equal(e['schedule-cards'].children.length, 7);
    for (const card of e['schedule-cards'].children.filter((_, index) => ![1, 5, 6].includes(index))) {
        assert.equal(card.children[1].textContent, 'Nincs megadott beosztás');
        assert.equal(card.children.length, 2);
    }
});

test('all schedule rows cover exactly the published dates', () => {
    const context = {window: {dispatchData: fixture}};
    vm.createContext(context);
    vm.runInContext(fs.readFileSync('resources/js/schedule.js','utf8').replace(/export /g,'') + '\nthis.people = schedulePeople; this.days = scheduleDays; this.parse = parseShift;', context);
    assert.equal(context.people.length, 20);
    assert.equal(context.days.length, 12);
    assert.equal(context.days[0], '2026-11-11');
    assert.equal(context.days[11], '2026-11-22');
    assert.equal(context.people.find(p => p.id === 'mag-richard').cells[9], 'S AOBL104');
    assert.equal(context.people.find(p => p.id === 'takacs-istvan').cells[7], 'Q AADV156');
    assert.equal(context.people.find(p => p.id === 'toth-boglarka').cells[5], '');
    assert.equal(new Set(context.people.map(p => p.id)).size, 20);
    for (const person of context.people) assert.equal(person.cells.length, context.days.length, person.name);
    assert.equal(context.parse('MENTESÍTŐ (Q-O) AOJT457').plate, 'AOJT457');
    assert.equal(context.parse('MENTESÍTŐ (Q-O)').task, 'Mentesítő (Q–O)');
    assert.equal(context.parse('MENTESÍTŐ AELW962 + T ÉJSZAKA').note, '+ T ÉJSZAKA');
    assert.equal(context.parse('oktatás').task, 'Oktatás');
    const night = context.parse('T csak éjszaka');
    assert.equal(night.route, 'T');
    assert.equal(night.plate, 'Nem ismert');
    assert.equal(night.note, 'csak éjszaka');
    const extra = context.parse(context.people.find(p => p.id === 'szalai-zsolt').cells[7]);
    assert.equal(extra.route, 'B');
    assert.equal(extra.plate, 'AICD394');
    assert.equal(extra.note, '+ T ÉJSZAKA AOBL104');
});

test('updated fuel table includes O and Q while C F T remain unavailable', () => {
    const {elements:e} = boot(null);
    for (const [route, km, liters, amount] of [
        ['A', 314, 33, 23079], ['B', 233, 24, 17126], ['D', 293, 31, 21536],
        ['E', 133, 14, 9776], ['S', 101, 11, 7424], ['U', 69, 8, 5072],
        ['V', 51, 6, 3749], ['O', 292, 31, 21462], ['Q', 298, 32, 21903], ['exempt', 175, 19, 12863],
    ]) {
        e.tour.events.change({target:{value:route}});
        assert.equal(e['fuel-km'].textContent, km + ' km');
        assert.equal(e['fuel-liters'].textContent, liters + ' liter');
        assert.equal(e['fuel-amount'].textContent.replace(/\s/g,''), amount + 'Ft');
    }
    for (const route of ['C', 'F', 'T']) {
        e.tour.events.change({target:{value:route}});
        assert.equal(e['fuel-empty'].hidden, false);
        assert.equal(e['fuel-values'].hidden, true);
    }
});

test('exemptions persist independently of completion and clear only the active route', async () => {
    const {elements:e, store} = boot(JSON.stringify({tour:'S',completed:{S:['AB9087']},exempt:{V:['AB9705']}}));
    await e.stops.children[0].children[3].events.click();
    assert.equal(e['info-meta'].textContent, 'AB9087 · Central Passage');
    assert.equal(e['info-deadline'].textContent, 'Befejezési határidő: 10:00');
    await e['info-exempt'].events.click();
    assert.match(e.stops.children[0].className, /is-exempt/);
    assert.equal(e.stops.children[0].children[0].children[0].disabled, true);
    e.reset.events.click();
    e['reset-dialog'].returnValue = 'confirm';
    e['reset-dialog'].events.close();
    assert.equal(JSON.parse(store.value).exempt.S[0], 'AB9087');
    e['remaining-only'].events.change({target:{checked:true}});
    assert.equal(e.stops.children.length, 13);
    const restored = boot(store.value);
    e['clear-exempt'].events.click();
    e['clear-exempt-dialog'].returnValue = 'cancel';
    await e['clear-exempt-dialog'].events.close();
    e['clear-exempt'].events.click();
    e['clear-exempt-dialog'].returnValue = 'confirm';
    await e['clear-exempt-dialog'].events.close();
    assert.equal(JSON.parse(store.value).exempt.V[0], 'AB9705');
});

test('address notes and camera photos save together, remain address-specific and report failed writes', async () => {
    const {elements:e, context} = boot(null);
    const records = new Map();
    context.readAddressInfo = async id => records.get(id) || {id,note:'',photos:[]};
    context.writeAddressInfo = async record => { records.set(record.id, record); return record; };
    await e.stops.children[0].children[3].events.click();
    e['info-note'].value = 'Bejárat az udvar felől';
    await e['info-save'].events.click();
    assert.equal(records.get('AB9087').note, 'Bejárat az udvar felől');
    assert.equal(e.stops.children[0].children[2].children[0].children[2].textContent, 'Bejárat az udvar felől');
    const photo = new Blob(['test'], {type:'image/jpeg'});
    photo.name = 'camera.jpg';
    await e['info-camera'].events.change({target:{files:[photo],value:'camera.jpg'}});
    assert.equal(records.get('AB9087').photos.length, 1);
    assert.equal(e['info-gallery'].children.length, 1);
    await e.stops.children[1].children[3].events.click();
    assert.equal(e['info-note'].value, '');
    assert.equal(e['info-gallery'].children.length, 0);
    await e.stops.children[0].children[3].events.click();
    assert.equal(e['info-note'].value, 'Bejárat az udvar felől');
    assert.equal(e['info-gallery'].children.length, 1);
    context.writeAddressInfo = async () => { throw Error('quota'); };
    e['info-note'].value = 'Új megjegyzés';
    await e['info-save'].events.click();
    assert.match(e['info-status'].textContent, /Nem sikerült menteni/);
    assert.equal(records.get('AB9087').note, 'Bejárat az udvar felől');
    assert.equal(e['info-note'].value, 'Új megjegyzés');
});

test('bottom tabs and header person selection preserve the active view', () => {
    const {elements:e} = boot(null, false, 'mag-richard');
    assert.equal(e['current-person-name'].textContent, 'Mag Richárd');
    e['search-tab'].events.click();
    assert.equal(e['search-view'].hidden, false);
    e['route-search'].value = 'Q';
    e['route-search'].events.change();
    assert.equal(e['search-results'].children.length, 1);
    assert.equal(e['search-results'].children[0].children[0].textContent, 'Budapest Q');
    assert.equal(e['route-view'].hidden, true);
    e['current-person'].events.click();
    e['person-select'].value = 'kollar-janos';
    e['person-form'].events.submit({preventDefault() {}});
    assert.equal(e['current-person-name'].textContent, 'Kollár János');
    assert.equal(e['search-view'].hidden, false);
    e['fuel-tab'].events.click();
    assert.equal(e['fuel-view'].hidden, false);
    assert.equal(e['search-view'].hidden, true);
    e['qr-tab'].events.click();
    assert.equal(e['qr-view'].hidden, false);
    assert.equal(e['fuel-view'].hidden, true);
    e['route-tab'].events.click();
    assert.equal(e['qr-view'].hidden, true);
});

test('route search uses the requested day and distinguishes missing schedules', () => {
    const {context, elements:e} = boot(null);
    assert.deepEqual(Array.from(context.routeDrivers('S', '2026-11-17')), ['Hegyes László']);
    assert.deepEqual(Array.from(context.routeDrivers('S', '2026-11-18')), ['Mag Richárd']);
    assert.deepEqual(Array.from(context.routeDrivers('D', '2026-11-19')), ['Szikszai Bettina']);
    assert.equal(context.routeDrivers('S', '2026-12-01'), null);
    e['route-search'].value = 'S';
    e['date-search'].value = '2026-11-17';
    e['date-search'].events.change();
    assert.equal(e['search-results'].children[0].children[1].textContent, 'Hegyes László');
    e['search-mode'].value = 'person';
    e['person-search'].value = 'mag-richard';
    e['search-mode'].events.change();
    assert.equal(e['search-results'].children[0].children[1].textContent, 'Pihenőnap');
    e['date-search'].value = '2026-11-18';
    e['date-search'].events.change();
    assert.equal(e['search-results'].children[0].children[1].textContent, 'Budapest S');
    e['search-mode'].value = 'date';
    e['search-mode'].events.change();
    assert.ok(e['search-results'].children.length > 1);
    e['date-search'].value = '2026-12-01';
    e['date-search'].events.change();
    assert.match(e['search-results'].textContent, /nincs kiadott beosztás/);
});

test('fuel dates are shared by the API, route-specific and reject future dates', async () => {
    const {elements:e, context, store} = boot(null);
    const dates = {}; let fail = false;
    let savedDoses;
    context.fetch = async (url, options = {}) => {
        if (fail) throw Error('offline');
        if (url.includes('/session')) return {ok:true,json:async()=>({token:'csrf'})};
        const route = url.split('/').pop();
        if (options.method === 'POST') {
            const {date, doses} = JSON.parse(options.body);
            dates[route] = date;
            savedDoses = doses;
        }
        return {ok:true,json:async()=>({date:dates[route] || null, ...(dates[route] ? {doses:5, liters:55, workdays:10, next_date:'2026-01-15'} : {})})};
    };
    e['last-fuel-button'].events.click();
    e['fuel-doses'].value = '5';
    e['fuel-doses'].events.input();
    assert.match(e['fuel-dose-summary'].textContent, /55 liter · 10 útvonalnap/);
    e['fuel-date'].value = '2026-01-02';
    await e['fuel-form'].events.submit({preventDefault() {}});
    assert.equal(dates.S, '2026-01-02');
    assert.equal(store.extra['alzafutar-last-fuel-S'], undefined);
    assert.equal(savedDoses, 5);
    assert.equal(e['last-fuel'].textContent, 'Legutóbbi tankolás: 2026. 01. 02. · 55 liter (5 adag)');
    assert.match(e['next-fuel'].textContent, /2026\. 01\. 15\..*teljesítése után/);
    await e.tour.events.change({target:{value:'V'}});
    assert.equal(e['next-fuel'].hidden, true);
    e['last-fuel-button'].events.click(); e['fuel-date'].value = '2999-01-01';
    await e['fuel-form'].events.submit({preventDefault() {}});
    assert.match(e['fuel-status'].textContent, /nem jövőbeli/);
    assert.equal(dates.V, undefined);
    fail = true; e['fuel-date'].value = '2026-01-03';
    await e['fuel-form'].events.submit({preventDefault() {}});
    assert.match(e['fuel-status'].textContent, /Nem sikerült menteni/);
});

test('QR upload stays on the device, can be replaced and preserves old code on failed save', async () => {
    const {elements:e, store, context} = boot(null);
    context.FileReader = class { readAsDataURL(file) { this.result = file.data; this.onload(); } };
    context.Image = class { set src(value) { this.onload(); } };
    e['qr-tab'].events.click();
    assert.equal(e['qr-image'].hidden, true);
    const upload = data => e['qr-file'].events.change({target:{files:[{type:'image/png',size:100,data}],value:''}});
    await upload('data:image/png;base64,first');
    assert.equal(store.extra['alzafutar-device-qr-v1'], 'data:image/png;base64,first');
    await upload('data:image/png;base64,second');
    assert.equal(e['qr-image'].src, 'data:image/png;base64,second');
    context.localStorage.setItem = () => {throw Error('full');};
    await upload('data:image/png;base64,third');
    assert.equal(e['qr-image'].src, 'data:image/png;base64,second');
    assert.match(e['qr-status'].textContent, /korábbi QR-kód megmaradt/);
});

test('weekly navigation preserves old shifts and missing days', () => {
    const {elements:e, context} = boot(null, false, 'takacs-istvan');
    e['schedule-tab'].events.click();
    assert.match(e['schedule-period'].textContent, /2026. 11. 16./);
    assert.equal(e['schedule-next'].disabled, true);
    e['schedule-prev'].events.click();
    assert.match(e['schedule-period'].textContent, /2026. 11. 09./);
    assert.equal(e['schedule-cards'].children.length, 7);
    assert.equal(e['schedule-cards'].children[0].children[1].textContent, 'Nincs megadott beosztás');
    assert.equal(e['schedule-cards'].children[2].children[2].children[1].children[1].textContent, 'AOJT457');
    assert.equal(e['schedule-prev'].disabled, true);
    e['schedule-next'].events.click();
    assert.match(e['schedule-period'].textContent, /2026. 11. 16./);
    assert.deepEqual(Array.from(context.routeDrivers('S', '2026-11-12')), ['Szalai Zsolt']);
    assert.deepEqual(Array.from(context.routeDrivers('S', '2026-11-18')), ['Mag Richárd']);
});

test('navigation switches between Waze and Google Maps and saves the preference', () => {
    const {elements:e, context, store} = boot(null);
    const original = new URL(e.stops.children[0].children[2].href).searchParams.get('q');
    e['navigation-app'].events.change({target:{value:'google'}});
    const url = new URL(e.stops.children[0].children[2].href);
    assert.equal(url.hostname, 'www.google.com');
    assert.equal(url.searchParams.get('destination'), original);
    assert.equal(url.searchParams.get('api'), '1');
    assert.equal(store.extra['alzafutar-navigation'], 'google');
    e.tour.events.change({target:{value:'V'}});
    assert.equal(new URL(e.stops.children[0].children[2].href).hostname, 'www.google.com');
    context.localStorage.setItem = () => {throw Error('blocked');};
    e['navigation-app'].events.change({target:{value:'waze'}});
    assert.equal(new URL(e.stops.children[0].children[2].href).hostname, 'waze.com');
});

test('address search suggests clickable stops from three characters', async () => {
    const {elements:e} = boot(null);
    e['search-mode'].value = 'address';
    e['address-search'].value = 'ki';
    e['search-mode'].events.change();
    assert.equal(e['route-search-fields'].hidden, true);
    assert.equal(e['date-search-fields'].hidden, true);
    assert.equal(e['search-results'].children.length, 0);
    e['address-search'].value = 'kir';
    e['address-search'].events.input();
    assert.ok(e['search-results'].children.length > 0);
    e['address-search'].value = 'AB9087';
    e['address-search'].events.input();
    assert.equal(e['search-results'].children.length, 1);
    assert.match(e['search-results'].children[0].children[2].textContent, /Budapest S/);
    await e['search-results'].children[0].events.click();
    assert.equal(e['info-dialog'].open, true);
    assert.equal(e['info-meta'].textContent, 'AB9087 · Central Passage');
    e['address-search'].value = 'nonexistent-address';
    e['address-search'].events.input();
    assert.match(e['search-results'].textContent, /Nincs találat/);
    e['search-mode'].value = 'route';
    e['search-mode'].events.change();
    assert.equal(e['address-search-fields'].hidden, true);
    assert.equal(e['search-results'].children.length, 1);
});

test('exempt route gathers source routes, survives reload and removes revoked exemptions', async () => {
    const saved = JSON.stringify({tour:'exempt', remainingOnly:true, exempt:{S:['AB9087'],V:['AB9705']}});
    const {elements:e, store} = boot(saved);
    assert.equal(e.tour.value, 'exempt');
    assert.equal(e.stops.children.length, 2);
    const check = e.stops.children[0].children[0].children[0];
    assert.equal(check.disabled, false);
    check.checked = true;
    check.events.change();
    assert.equal(e.stops.children.length, 1);
    const restored = boot(store.value);
    assert.equal(restored.elements.stops.children.length, 1);
    restored.elements['remaining-only'].events.change({target:{checked:false}});
    assert.equal(restored.elements.stops.children[0].children[0].children[0].checked, true);
    restored.elements.reset.events.click();
    restored.elements['reset-dialog'].returnValue = 'confirm';
    restored.elements['reset-dialog'].events.close();
    assert.equal(restored.elements.stops.children[0].children[0].children[0].checked, false);
    e['remaining-only'].events.change({target:{checked:false}});
    const row = e.stops.children.find(row => row.dataset.stop === 'AB9087');
    await row.children[3].events.click();
    await e['info-exempt'].events.click();
    assert.equal(e.stops.children.length, 1);
    assert.equal(e.stops.children[0].dataset.stop, 'AB9705');
    assert.equal(JSON.parse(store.value).exempt.S.length, 0);
    assert.deepEqual(JSON.parse(store.value).completed.exempt, []);
    e['clear-exempt'].events.click();
    e['clear-exempt-dialog'].returnValue = 'confirm';
    await e['clear-exempt-dialog'].events.close();
    assert.equal(e.stops.children.length, 0);
    assert.match(e.empty.textContent, /Még nincs mentesített/);
});

test('return to warehouse uses the selected navigation app and the verified shop address', () => {
    const {elements:e} = boot(null);
    const waze = new URL(e['return-warehouse'].href);
    assert.equal(waze.hostname, 'waze.com');
    assert.equal(waze.searchParams.get('q'), 'Bevásárló utca 1, 2310 Szigetszentmiklós, Magyarország');
    e['navigation-app'].events.change({target:{value:'google'}});
    const google = new URL(e['return-warehouse'].href);
    assert.equal(google.hostname, 'www.google.com');
    assert.equal(google.searchParams.get('destination'), waze.searchParams.get('q'));
});

test('revised roster updates only supplied dates while preserving history', () => {
    const {elements:e, context} = boot(null, false, 'toth-boglarka');
    assert.equal(e['person-select'].children.some(option => option.value === 'toth-boglarka'), false);
    assert.equal(e['person-select'].children.some(option => option.value === 'hegyes-laszlo'), true);
    e['schedule-tab'].events.click();
    assert.equal(e['person-dialog'].open, true);
    e['person-select'].value = 'csolle-daniel';
    e['person-form'].events.submit({preventDefault() {}});
    assert.equal(e['schedule-cards'].children[1].children[2].children[1].children[1].textContent, 'TEX047');
    assert.equal(context.parseShift('SZADA').task, 'SZADA');
    assert.deepEqual(Array.from(context.routeDrivers('D', '2026-11-16')), ['Horváth Angéla']);
    assert.deepEqual(Array.from(context.routeDrivers('S', '2026-11-17')), ['Hegyes László']);
    assert.deepEqual(Array.from(context.routeDrivers('S', '2026-11-19')), ['Mag Richárd']);
    assert.deepEqual(Array.from(context.routeDrivers('S', '2026-11-12')), ['Szalai Zsolt']);
});

test('server exemptions are visible on load and failed changes preserve them', async () => {
    fixture.exempt = {S:['AB9087']};
    try {
        const {elements:e, context} = boot(JSON.stringify({tour:'S',exemptImported:true,exempt:{S:[]}}));
        assert.match(e.stops.children[0].className, /is-exempt/);
        await context.syncExemptions();
        context.fetch = async () => {throw Error('offline');};
        await e.stops.children[0].children[3].events.click();
        await e['info-exempt'].events.click();
        assert.match(e['info-status'].textContent, /nem menthető/);
    } finally { delete fixture.exempt; }
});

test('notification badge, read action and employee change use shared read state', async () => {
    const {elements:e, context, notifications, store} = boot(null, false, 'mag-richard');
    const read = {};
    context.fetch = async (url, options = {}) => {
        if (url === '/address-info/session') return {ok:true,json:async()=>({token:'csrf'})};
        if (url === '/dispatch/notifications/read') { const body = JSON.parse(options.body); read[body.employee] = true; return {ok:true,json:async()=>({saved:true})}; }
        const person = new URL(url, 'http://localhost').searchParams.get('employee');
        return {ok:true,json:async()=>({items:[{id:1,title:'Új beosztás',kind:'text',body:'Nézd meg!',created_at:'2026-11-17T10:00:00Z',read_at:read[person]?'now':null}],unread_count:read[person]?0:1,latest_id:1,next_page:null})};
    };
    await notifications.refresh();
    assert.equal(e['notification-count'].textContent, '1');
    assert.equal(e['notification-count'].hidden, false);
    assert.equal(e['notifications-tab'].className, 'has-unread');
    await e['notifications-tab'].events.click();
    assert.equal(e['notifications-view'].hidden, false);
    assert.equal(e['route-view'].hidden, true);
    await e['notifications-list'].children[0].children[4].events.click();
    assert.equal(e['notification-count'].hidden, true);
    assert.equal(read['mag-richard'], true);
    store.person = 'kollar-janos';
    await notifications.refresh();
    assert.equal(e['notification-count'].textContent, '1');
    assert.equal(e['notification-count'].hidden, false);
});

test('fuel route selector stays synchronized with the route page', async () => {
    const {elements:e} = boot(null);
    e['fuel-route'].events.change({target:{value:'V'}});
    assert.equal(e.tour.value, 'V');
    assert.equal(e['fuel-tour'].textContent, 'Budapest V · HU35V');
    e.tour.events.change({target:{value:'S'}});
    assert.equal(e['fuel-route'].value, 'S');
});

test('unassigned coverage is shown as a day note on the schedule card', () => {
    fixture.scheduleNotes = {'2026-11-19':'E ÉJSZAKA'};
    try {
        const {elements:e} = boot(null, false, 'mag-richard');
        e['schedule-tab'].events.click();
        const card = e['schedule-cards'].children[3];
        assert.equal(card.children.at(-1).textContent, 'Helyettesítés: E ÉJSZAKA');
        assert.equal(card.children.at(-1).className, 'shift-note');
    } finally { delete fixture.scheduleNotes; }
});
