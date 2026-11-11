import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../apps/customer/src/model.ts';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === './home-presentation' && context.parentURL?.endsWith('/category-presentation.ts')) return nextResolve('./home-presentation.ts', context);
  return nextResolve(specifier, context);
} });
const { categoryRows, categoryRoute, categoryFilterSupport } = await import('../apps/customer/src/category-presentation.ts');
const source = () => catalog.map(c => ({ id: c.id, name: c.name, available: c.id !== 'moving' }));

test('The twelve visible categories retain correct photo mappings after founder visibility changes', () => {
  const rows = categoryRows(source());
  assert.equal(rows.length, 12); assert.equal(new Set(rows.map(r => r.key)).size, 12);
  assert.deepEqual(rows.filter(r => !r.photo).map(r => r.key), []);
  for (const [key, photo] of [['boiler','boiler'],['painting','painting'],['cleaning','cleaning'],['sofa','sofa'],['carpet','carpet'],['moving','moving'],['towing','towing'],['tire','tire']]) assert.equal(rows.find(r => r.key === key).photo, photo);
});
test('Available categories precede planned entries and keep actual input catalog order', () => {
  const items = source(); [items[0],items[2]] = [items[2],items[0]];
  const rows = categoryRows(items);
  assert.deepEqual(rows.filter(r => r.available).map(r => r.categoryId), items.filter(c => c.available).map(c => c.id));
  const firstInactive = rows.findIndex(r => !r.available);
  assert.equal(firstInactive, 5); assert.ok(rows.slice(firstInactive).every(r => !r.available));
});
test('An unavailable/unknown/moving catalog can never activate planned services', () => {
  assert.ok(categoryRows([]).every(r => !r.available));
  const injected = ['moving','electrical','plumbing','climate','furniture','appliances','curtain','towing','tire'].map(id => ({id,name:id,available:true}));
  assert.ok(categoryRows(injected).every(r => !r.available));
  assert.ok(categoryRows(source().map(c => ({...c,available:false}))).every(r => categoryRoute(r).screen === 'soon'));
});
test('Both alphabetical modes sort within availability partitions, never across them', () => {
  for (const sort of ['az','za']) {
    const rows = categoryRows(source(), '', sort), firstInactive = rows.findIndex(r => !r.available);
    assert.equal(firstInactive,5);
    for (const group of [rows.slice(0,5),rows.slice(5)]) for (let i=1;i<group.length;i++) assert.ok(group[i-1].name.localeCompare(group[i].name,'tr') * (sort === 'az'?1:-1) <= 0);
  }
  assert.equal(categoryFilterSupport.homeWorkplace,false); assert.equal(categoryFilterSupport.popularity,false);
});
test('Search supports Turkish letters, category aliases and honest empty results', () => {
  assert.deepEqual(categoryRows(source(),'HALI').map(r=>r.key),['carpet']);
  assert.deepEqual(categoryRows(source(),'SU TESİSATI').map(r=>r.key),['plumbing']);
  assert.deepEqual(categoryRows(source(),' oto ').map(r=>r.key),['towing','tire']);
  assert.equal(categoryRows(source(),'usta').length,0);
  assert.equal(categoryRows(source(),'  ').length,12);
  for(const query of ['Beyaz Eşya', 'Perde Temizliği'])assert.equal(categoryRows(source(),query).length,0);
});
test('Existing active IDs route to service; all seven inactive entries route only to soon', () => {
  const rows=categoryRows(source());
  for(const row of rows){const route=categoryRoute(row);assert.equal(route.screen,row.available?'service':'soon');assert.deepEqual(route.params,row.categoryId?{category:row.categoryId}:{});}
  assert.equal(rows.filter(r=>categoryRoute(r).screen==='service').length,5);
  assert.equal(categoryRoute({...rows.find(r=>r.key==='moving'),available:true}).screen,'soon');
});
test('Filtering and sorting do not mutate the authoritative catalog', () => {
  const items=source(), before=JSON.stringify(items);
  categoryRows(items,'a','za');categoryRows(items,'','az');assert.equal(JSON.stringify(items),before);
});
