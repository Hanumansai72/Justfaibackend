const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const uri = process.env.MARKETPLACE_TEST_MONGODB_URI;
test('Marketplace API authenticates real accounts and isolates listings and entitlements', { skip: !uri }, async () => {
  // The optional URI may address only a local test server. Always use a fresh database name.
  assert.match(uri, /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/);
  const database = 'jf_marketplace_test_' + randomUUID().replaceAll('-', '');
  process.env.NODE_ENV = 'test';
  process.env.ENABLE_REDIS = 'false';
  process.env.REDIS_HOST = '';
  process.env.REDIS_URL = '';
  process.env.ENABLE_DEV_ADMIN = 'false';
  await mongoose.connect(uri, { dbName: database, serverSelectionTimeoutMS: 3000 });
  after(async () => {
    try {
      assert.equal(mongoose.connection.name, database);
      assert.match(database, /^jf_marketplace_test_[a-f0-9]{32}$/);
      await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  });

  const Client = require('../src/models/Client/login.model');
  const User = require('../src/models/User.model').Schema;
  const models = require('../src/models/Marketplace.model');
  const app = require('../app');
  await Promise.all([Client, User, ...Object.values(models)].map(Model => Model.init()));
  const password = 'test-account-local-only';
  const passwordHash = await bcrypt.hash(password, 4);
  const suffix = '@example.test';
  const [client] = await Client.create([
    { email: 'a'+suffix, password: passwordHash, fullName: 'Customer A' },
    { email: 'b'+suffix, password: passwordHash, fullName: 'Customer B' },
  ]);
  await User.create([
    { email: 'creator'+suffix, passwordHash, role: 'FREELANCER', status: 'ACTIVE' },
    { email: 'other'+suffix, passwordHash, role: 'FREELANCER', status: 'ACTIVE' },
    { email: 'admin'+suffix, passwordHash, role: 'ADMIN', status: 'ACTIVE', adminUsername: 'operator' },
    { email: 'resolver'+suffix, passwordHash, role: 'DISPUTE_RESOLVER', status: 'ACTIVE' },
  ]);

  const server = app.listen(0, '127.0.0.1');
  after(() => new Promise(resolve => server.close(resolve)));
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function call(method, path, cookie, body, headers = {}) {
    const response = await fetch(origin+'/api/marketplace'+path, {
      method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie') };
  }
  async function login(role, name) {
    const result = await call('POST','/login',null,{role,identifier:role==='ADMIN'&&name==='admin'?'operator':name+suffix,password});
    assert.equal(result.status,200,JSON.stringify(result.data));
    assert.equal(result.data.user.role,role);
    assert.match(result.cookie,/HttpOnly/i);
    assert.match(result.cookie,/Path=\/api\/marketplace/i);
    return result.cookie.split(';')[0];
  }

  assert.equal((await call('GET','/subscriptions')).status,401);
  assert.equal((await call('POST','/login',null,{role:'ADMIN',identifier:'resolver'+suffix,password})).status,401);
  assert.equal((await call('POST','/login',null,{role:'CLIENT',identifier:'a'+suffix,password},{origin:'https://untrusted.example.test'})).status,403);
  const [customer,otherCustomer,creator,otherCreator,admin] = await Promise.all([
    login('CLIENT','a'), login('CLIENT','b'), login('FREELANCER','creator'),login('FREELANCER','other'), login('ADMIN','admin'),
  ]);
  const agentId = randomUUID();
  const details = {
    name:'Report Agent',description:'Create a structured report.',category:'Research',method:'External API endpoint',
    endpoint:'https://service.example.test/agent',schema:'{"input":"string"}',integrations:'Notion',pricing:'Free',price:'0',
    limits:'100',trial:true,
  };
  const save = (cookie, id=agentId, revision=0, submit=false, input=details) =>
    call('PUT','/listings/'+id,cookie,{revision,submit,details:input});
  const review = (cookie, revision, action, note, id=agentId) =>
    call('POST','/listings/'+id+'/review',cookie,{revision,action,note});

  assert.equal((await save(customer)).status,403);
  assert.equal((await save(creator,randomUUID(),0,true,{...details,endpoint:'https://name:secret@example.test'})).status,400);
  assert.equal((await save(creator)).data.listing.status,'Draft');
  assert.equal((await call('GET','/catalog')).data.items.length,0);
  assert.equal((await call('GET','/listings',otherCreator)).data.items.length,0);
  assert.equal((await save(otherCreator,agentId,1)).status,404);
  assert.equal((await save(creator,agentId,1,true)).data.listing.status,'Pending review');
  assert.equal((await review(creator,2,'approve','')).status,403);
  assert.equal((await review(admin,1,'approve','')).status,409);
  assert.equal((await review(admin,2,'approve','')).data.listing.status,'Published');
  const publicAgent=(await call('GET','/catalog')).data.items[0];
  assert.equal(publicAgent.id,agentId);
  for(const key of ['endpoint','schema','creatorId','note','published'])assert.equal(Object.hasOwn(publicAgent,key),false);
  assert.equal((await save(creator,agentId,3,true,{...details,name:'Updated draft'})).status,200);
  assert.equal((await call('GET','/catalog')).data.items[0].name,'Report Agent');
  assert.equal((await review(admin,4,'approve','')).status,200);
  assert.equal((await call('GET','/catalog')).data.items[0].name,'Updated draft');

  const subscribe = (cookie, options={}) => call('POST','/subscriptions',cookie,{agentId,tier:'Starter',yearly:false,trial:false,...options});
  assert.equal((await subscribe(creator)).status,403);
  assert.equal((await subscribe(customer,{tier:'Pro'})).status,409);
  const resulting = await Promise.all([subscribe(customer),subscribe(customer),subscribe(customer)]);
  assert.ok(resulting.every(result=>result.status===200));
  const sub=resulting[0].data.subscription;
  assert.ok(resulting.every(result=>result.data.subscription.id===sub.id));
  assert.equal(await models.MarketplaceSubscription.countDocuments(),1);
  const path='/subscriptions/'+encodeURIComponent(sub.id);
  assert.equal((await call('PATCH',path,otherCustomer,{action:'cancel'})).status,404);
  assert.deepEqual((await call('GET','/subscriptions',otherCustomer)).data.items,[]);
  assert.equal((await call('GET',path+'/entitlement',customer)).status,404);
  assert.equal((await call('PATCH',path,customer,{action:'configure',workspace:'Work',permission:'Read only',integrations:['Notion']})).status,200);
  assert.equal((await call('GET',path+'/entitlement',customer)).status,200);
  assert.equal((await call('PATCH',path,customer,{action:'cancel'})).data.subscription.status,'Canceled');
  assert.equal((await call('GET',path+'/entitlement',customer)).status,200);
  const creatorView=(await call('GET','/subscriptions',creator)).data.items;
  assert.equal(creatorView.length,1);
  assert.equal(creatorView[0].workspace,undefined);
  assert.equal((await call('GET','/subscriptions',otherCreator)).data.items.length,0);
  assert.equal((await review(admin,5,'suspend','Review requested')).status,200);
  assert.equal((await call('GET',path+'/entitlement',customer)).status,404);
  assert.equal((await call('GET','/subscriptions',customer)).data.items[0].listingAvailable,false);
  assert.equal((await review(admin,6,'restore','Review completed')).status,200);
  const trial=(await subscribe(otherCustomer,{tier:'Pro',trial:true})).data.subscription;
  await models.MarketplaceSubscription.updateOne({_id:trial.id},{$set:{endsAt:new Date(0)}});
  assert.equal((await subscribe(otherCustomer,{tier:'Pro',trial:true})).status,409);
  assert.equal((await call('POST','/logout',customer)).status,200);
  assert.equal((await call('GET','/session',customer)).status,401);
  const fresh=await login('CLIENT','a');
  assert.equal((await call('GET','/subscriptions',fresh)).data.items[0].id,sub.id);
  await Client.updateOne({_id:client._id},{$inc:{tokenVersion:1}});
  assert.equal((await call('GET','/session',fresh)).status,401);
});
