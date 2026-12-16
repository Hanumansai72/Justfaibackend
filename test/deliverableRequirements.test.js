const {test}=require('node:test');const assert=require('node:assert/strict');
const {normalize,validate}=require('../src/services/deliverableRequirements.service');
const files=[{originalname:'REPORT.PDF'}],links=[{url:'https://example.test'}];
test('legacy projects remain unrestricted and selected formats are normalized',()=>{
 assert.equal(normalize().mode,'any');assert.doesNotThrow(()=>validate(null,[],[]));assert.deepEqual(normalize({mode:'files',fileTypes:['pdf','pdf'],instructions:' report '}),{mode:'files',fileTypes:['pdf'],instructions:'report'});
});
test('clients cannot request unsafe formats or empty required types',()=>{
 for(const rule of [{mode:'files',fileTypes:[]},{mode:'files',fileTypes:['exe']},{mode:'other',fileTypes:[]}])assert.throws(()=>normalize(rule),error=>error.status===400);
});
test('files, links, combined deliveries and every uploaded extension follow the client rule',()=>{
 const rule={mode:'files',fileTypes:['pdf']};assert.doesNotThrow(()=>validate(rule,files,[]));assert.throws(()=>validate(rule,[],links),/requires at least one delivery file/);assert.throws(()=>validate(rule,[...files,{originalname:'source.zip'}],[]),/Accepted delivery/);assert.throws(()=>validate(rule,files,links),/files only/);
 assert.doesNotThrow(()=>validate({...rule,mode:'files_and_links'},files,links));assert.throws(()=>validate({...rule,mode:'files_and_links'},files,[]),/delivery link/);assert.throws(()=>validate({mode:'links',fileTypes:[]},files,links),/links only/);
});
