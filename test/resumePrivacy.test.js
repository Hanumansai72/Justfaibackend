const {test}=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');
let destroyed=0,failParse=false;
const pdfPath=require.resolve('pdf-parse');require.cache[pdfPath]={id:pdfPath,filename:pdfPath,loaded:true,exports:{PDFParse:class{async getText(){if(failParse)throw new Error('Private parser diagnostics');return {text:'Ada Lovelace\nDeveloper',totalPageNum:1};}async destroy(){destroyed++;}}}};
const pdfParser=require.cache[pdfPath].exports;
let parserLoads=0;
Object.defineProperty(require.cache[pdfPath],'exports',{get(){parserLoads++;return pdfParser;}});
const extract=require('../src/services/resume_extract');
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('resume extraction stays local without both configuration and consent and does not invent projects or rates',async()=>{
 assert.equal(parserLoads,0,'the API must be able to load resume handling without the PDF parser');
 const original=global.fetch;let requests=0;global.fetch=async()=>{requests++;throw Error('Should not contact provider');};
 try{process.env.ENABLE_RESUME_AI='true';process.env.OPENROUTER_API_KEY='test';process.env.OPENROUTER_MODEL='test';
  const output=response();await extract({file:{originalname:'resume.txt',buffer:Buffer.from('Ada Lovelace\nSkills: React\nEducation: Mathematics')},body:{}},output);
  assert.equal(output.code,200);assert.equal(requests,0);assert.equal(parserLoads,0);assert.deepEqual(output.body.extractedData.projects,[]);assert.equal(output.body.extractedData.hourlyRate,'');assert.equal(output.body.extractedData.experienceYears,'');
 }finally{global.fetch=original;}
});
test('resume signatures are checked and PDF parser resources close even after failure',async()=>{
 let output=response();await extract({file:{originalname:'fake.pdf',buffer:Buffer.from('Not a PDF')},body:{}},output);assert.equal(output.code,400);assert.equal(destroyed,0);
 failParse=true;output=response();await extract({file:{originalname:'valid.pdf',buffer:Buffer.from('%PDF-test')},body:{}},output);assert.equal(output.code,500);assert.equal(destroyed,1);assert.ok(!JSON.stringify(output.body).includes('Private parser diagnostics'));
});
