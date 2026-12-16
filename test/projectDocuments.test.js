const {test} = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const middleware = require('../src/middlewares/projectDocuments.middleware');
const path = require('node:path');
const inject = (relative,exports) => {const key=require.resolve(path.resolve(__dirname,relative));require.cache[key]={id:key,filename:key,loaded:true,exports};};
let allowed=true,queries=0,signatures=0;
inject('../src/services/workWorkflow.service',{context:async()=>{if(!allowed)throw Object.assign(new Error('Access denied'),{status:403});return {project:{_id:'project'}};}});
inject('../src/models/Client/Project.model',{findById:()=>{queries++;return {select:async()=>({pdrDocument:{_id:'pdr',publicId:'private/pdr'},referenceFiles:[]})};}});
inject('../src/services/deliveryFiles.service',{downloadUrl:()=>{signatures++;return 'https://example.com/signed-download';}});
const {projectDocument} = require('../src/controllers/WorkWorkflow.controller');

test('multipart accepts PDR and references and rejects invalid JSON or unexpected file fields',async()=>{
 const app=express();app.post('/',(req,res,next)=>{req.user={role:'CLIENT'};next();},middleware,(req,res)=>res.json({title:req.body.title,pdr:req.files.pdr[0].originalname,count:req.files.references?.length || 0}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const send = async (json,extra=false) => {const body=new FormData();body.append('project',json);body.append('pdr',new Blob(['%PDF-test'],{type:'application/pdf'}),'pdr.pdf');body.append(extra ? 'unknown' : 'references',new Blob(['notes'],{type:'text/plain'}),'notes.txt');return fetch(`http://127.0.0.1:${server.address().port}`,{method:'POST',body});};
 try {
  const valid=await send(JSON.stringify({title:'Project'}));assert.equal(valid.status,200);assert.deepEqual(await valid.json(),{title:'Project',pdr:'pdr.pdf',count:1});
  assert.equal((await send('not-json')).status,400);assert.equal((await send('{}',true)).status,400);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('project document download checks participant access before signing a private file',async()=>{
 const res=()=>({code:200,set(){return this;},status(code){this.code=code;return this;},json(data){this.data=data;return this;}});
 allowed=false;queries=0;signatures=0;let response=res();await projectDocument({params:{projectId:'project',assetId:'pdr'}},response);assert.equal(response.code,403);assert.equal(queries,0);assert.equal(signatures,0);
 allowed=true;response=res();await projectDocument({params:{projectId:'project',assetId:'missing'}},response);assert.equal(response.code,404);assert.equal(signatures,0);
 response=res();await projectDocument({params:{projectId:'project',assetId:'pdr'}},response);assert.equal(response.data.url,'https://example.com/signed-download');assert.equal(signatures,1);
});
