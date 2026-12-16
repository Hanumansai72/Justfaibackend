const {test}=require('node:test');const assert=require('node:assert/strict');
const {calculate}=require('../src/services/matchingAlgorithm.service');
const project={skills:['React','TypeScript'],category:'Web Development',Budget:100,currency:'INR'};
const freelancer={skills:[{name:'React.js'},{name:'TypeScript'}]};
test('canonical skills, aliases and project priorities determine weighted overlap without duplicate boosts',()=>{
 const catalog=[{_id:'react-id',name:'React',aliases:['reactjs']},{_id:'ts-id',name:'TypeScript'}];
 assert.equal(calculate(project,freelancer,{},catalog).factors.skills,100);
 const partial=calculate({...project,skillRequirements:[{name:'TypeScript',priority:'preferred'}]},{skills:[{name:'React.js'},{name:'ReactJS'},{name:'Extra'}]}, {},catalog);
 assert.equal(partial.factors.skills,67);assert.deepEqual(partial.missingSkills,['TypeScript']);
 assert.equal(calculate(project,{skills:[{name:'SQL'}]}, {},catalog).factors.skills,0);
});
test('cold-start reputation is neutral, optional data is omitted and no usable requirements give no score',()=>{
 const result=calculate(project,freelancer);assert.ok(result.score>60);assert.equal(result.factors.reviews,70);assert.equal(result.factors.reliability,50);assert.equal(result.factors.portfolio,null);assert.equal(result.factors.rateCompatibility,null);assert.equal(result.confidence,'limited');assert.ok(result.weights.skills>result.weights.reviews);
 assert.equal(calculate({skills:[]},freelancer).score,null);
});
test('rating confidence prevents one five-star review from beating many strong reviews',()=>{
 assert.ok(calculate(project,freelancer,{reviewCount:1,averageRating:5}).factors.reviews < calculate(project,freelancer,{reviewCount:80,averageRating:4.8}).factors.reviews);
});
test('relevant completed work and confidence-adjusted delivery history improve fit',()=>{
 const evidence={history:[{category:'Web Development',skills:['React'],completed:8,eligible:10,onTime:10,latest:'2026-10-01'}],reviewCount:20,averageRating:4.8,asOf:Date.parse('2026-10-09')};
 const result=calculate(project,freelancer,evidence);assert.equal(result.factors.experience,100);assert.equal(result.factors.reliability,86);assert.equal(result.confidence,'high');assert.equal(result.factors.recency,100);
 assert.equal(calculate({...project,category:'Data & AI',skills:['SQL']},freelancer,evidence).factors.experience,null);
});
test('only same-currency fixed bids affect budget fit; portfolio uses tag relevance, not item count',()=>{
 assert.equal(calculate(project,freelancer,{application:{bidamount:200,currency:'INR'}}).factors.rateCompatibility,50);
 assert.equal(calculate(project,freelancer,{application:{bidamount:200,currency:'USD'}}).factors.rateCompatibility,null);
 const item={tags:['React'],projectUrl:'https://example.test'};
 assert.equal(calculate(project,{...freelancer,portfolio:[item,item]}).factors.portfolio,50);
});
test('scores are deterministic, bounded, project specific and ignore sensitive attributes',()=>{
 const base=calculate(project,freelancer);assert.deepEqual(base,calculate(project,{...freelancer,country:'Any',age:99,gender:'Any',displayName:'Other',profilePhoto:'photo',aiMatchScore:100}));
 assert.notEqual(base.score,calculate({...project,skills:['Python']},freelancer).score);assert.ok(base.score>=0 && base.score<=100);
});
