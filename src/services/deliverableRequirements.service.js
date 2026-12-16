const path=require('node:path');
const FILE_TYPES=['pdf','zip','docx','xlsx','png','jpg','jpeg','webp','txt','md','csv','json'];
const MODES=['any','files','links','files_and_links'];
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
function normalize(value){
 if(value==null)return {mode:'any',fileTypes:[],instructions:''};
 if(typeof value!=='object' || Array.isArray(value) || !MODES.includes(value.mode))fail('Choose a valid deliverable format.');
 if(!Array.isArray(value.fileTypes) || value.fileTypes.length>FILE_TYPES.length || value.fileTypes.some(type=>!FILE_TYPES.includes(type)))fail('Choose supported deliverable file types.');
 const fileTypes=[...new Set(value.fileTypes)];
 if(['files','files_and_links'].includes(value.mode) && !fileTypes.length)fail('Choose at least one accepted file type.');
 if(typeof (value.instructions ?? '')!=='string' || (value.instructions || '').length>3000)fail('Deliverable instructions must contain at most 3000 characters.');
 return {mode:value.mode,fileTypes:['links'].includes(value.mode) ? [] : fileTypes,instructions:(value.instructions || '').trim()};
}
function validate(requirements,files,links){
 const rule=normalize(requirements);
 if(['files','files_and_links'].includes(rule.mode) && !files.length)fail('The client requires at least one delivery file.');
 if(['links','files_and_links'].includes(rule.mode) && !links.length)fail('The client requires at least one delivery link.');
 if(rule.mode==='links' && files.length)fail('This project accepts delivery links only.');
 if(rule.mode==='files' && links.length)fail('This project accepts delivery files only.');
 if(rule.fileTypes.length && files.some(file=>!rule.fileTypes.includes(path.extname(file.originalname || '').slice(1).toLowerCase())))fail(`Accepted delivery file types: ${rule.fileTypes.join(', ')}.`);
 return rule;
}
module.exports={FILE_TYPES,MODES,normalize,validate};
