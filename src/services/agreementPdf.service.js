const PDFDocument = require('pdfkit');
const { createHash } = require('node:crypto');
const schedule = require('./workSchedule.service');
const theme = { bg:'#101014',surface:'#1C1922',border:'#3A3047',purple:'#D0BCFF',accent:'#A078FF',text:'#F3EEF8',muted:'#BAACC9',green:'#A3DEB8' };
const validDate = value => value && Number.isFinite(new Date(value).getTime());
const date = value => validDate(value) ? new Date(value).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}) : 'Not scheduled';
const stamp = value => validDate(value) ? `${date(value)} at ${new Date(value).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'})} IST` : 'Not recorded';
const money = (value, currency) => `${currency || 'INR'} ${Number(value || 0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const clean = value => String(value ?? '').replace(/[\u2010-\u2015]/g,'-').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/\u2026/g,'...').replace(/\u00a0/g,' ');

async function render(project, agreement, options = {}) {
  if (!schedule.signed(agreement) || !agreement.agreementSnapshot) throw Object.assign(new Error('Both participants must sign before downloading the agreement.'),{status:409});
  const snapshot=agreement.agreementSnapshot;
  const completedAt=agreement.agreementCompletedAt || new Date(Math.max(new Date(agreement.clientSignedAt).getTime(),new Date(agreement.signedAt).getTime()));
  const milestones=snapshot.milestones || [];
  const liveMilestones=project.milestones || [];
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:44,bufferPages:true,info:{Title:`JustfAI agreement - ${snapshot.title}`,Author:'JustfAI',Subject:'Project scope, milestone schedule and recorded participant signatures'}});
    const chunks=[];doc.on('data',chunk=>chunks.push(chunk));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(chunks)));
    const left=44,width=doc.page.width-88,bottom=doc.page.height-58;
    let y=92;
    const font=(bold=false,size=10,color=theme.text)=>doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
    const line=(text,x,at,size=10,color=theme.text,bold=false)=>font(bold,size,color).text(clean(text),x,at,{lineBreak:false});
    const wrapped=(value,available=width,size=10,bold=false)=>{
      font(bold,size);
      const result=[];
      clean(value).split(/\r?\n/).forEach(paragraph=>{
        if(!paragraph.trim()){result.push('');return;}
        let current='';
        paragraph.split(/\s+/).forEach(word=>{
          const combined=current ? `${current} ${word}` : word;
          if(doc.widthOfString(combined)<=available){current=combined;return;}
          if(current){result.push(current);current='';}
          // Split long references and URLs so no line can run into the margin.
          let piece='';
          for(const character of word){if(piece && doc.widthOfString(piece+character)>available){result.push(piece);piece='';}piece+=character;}
          current=piece;
        });
        if(current)result.push(current);
      });
      return result;
    };
    const pageHeader=()=>{
      line('just',left,30,23,theme.accent,true);font(true,23);const offset=doc.widthOfString('just');line('fai',left+offset,30,23,theme.text,true);
      line(options.preview ? 'DESIGN PREVIEW / SAMPLE DATA' : 'PROJECT AGREEMENT',left+200,36,8,theme.muted,true);
      doc.save().moveTo(left,67).lineTo(left+width,67).strokeColor(theme.border).lineWidth(.7).stroke().restore();
    };
    const pageChrome=()=>{
      doc.save().rect(0,0,doc.page.width,doc.page.height).fill(theme.bg).restore();
      y=92;
    };
    const addPage=()=>{doc.addPage();pageChrome();};
    const ensure=height=>{if(y+height>bottom)addPage();};
    const paragraph=(value,{size=10,color=theme.muted,bold=false,gap=10,indent=0}={})=>{
      const lines=wrapped(value,width-indent,size,bold),leading=size*1.55;
      lines.forEach(text=>{ensure(leading);line(text,left+indent,y,size,color,bold);y+=leading;});y+=gap;
    };
    const section=(number,title)=>{ensure(65);y+=12;line(number,left,y+2,9,theme.accent,true);line(title,left+28,y,15,theme.text,true);y+=28;};
    const rule=()=>{doc.save().moveTo(left,y).lineTo(left+width,y).strokeColor(theme.border).lineWidth(.6).stroke().restore();y+=14;};
    const field=(label,value,x,at,fieldWidth)=>{
      line(label.toUpperCase(),x,at,7.5,theme.muted,true);
      wrapped(value,fieldWidth,10,true).forEach((text,index)=>line(text,x,at+16+index*14,10,theme.text,true));
    };
    pageChrome();
    paragraph('Project agreement',{size:25,color:theme.text,bold:true,gap:8});
    paragraph(snapshot.title || 'Untitled project',{size:14,color:theme.purple,bold:true,gap:14});
    paragraph(`REFERENCE  ${snapshot.projectId}`,{size:8,color:theme.muted,gap:16});
    const partyHeight=Math.max(wrapped(snapshot.client || 'Not recorded',width/2-44,10,true).length,wrapped(snapshot.freelancer || 'Not recorded',width/2-44,10,true).length)*14+38;
    ensure(partyHeight+96);
    doc.save().roundedRect(left,y,width,partyHeight+88,12).fillAndStroke(theme.surface,theme.border).restore();
    field('Client',snapshot.client || 'Not recorded',left+18,y+18,width/2-44);
    field('Freelancer',snapshot.freelancer || 'Not recorded',left+width/2+12,y+18,width/2-44);
    const summaryY=y+partyHeight+8;
    field('Total agreed budget',money(snapshot.budget,snapshot.currency),left+18,summaryY,width/2-44);
    field('Agreement completed',stamp(completedAt),left+width/2+12,summaryY,width/2-44);
    y+=partyHeight+104;
    section('01','Project scope');
    paragraph(snapshot.description || 'No project description recorded.');
    if(snapshot.skills?.length)paragraph(`Skills: ${snapshot.skills.map(item=>typeof item==='string' ? item : item.name).filter(Boolean).join(', ')}`,{size:9,color:theme.purple,gap:10});
    if(snapshot.deliveryRequirements){const rule=snapshot.deliveryRequirements;paragraph(`Delivery format: ${rule.mode.replace(/_/g,' ')}${rule.fileTypes?.length ? ' ('+rule.fileTypes.join(', ')+')' : ''}`);if(rule.instructions)paragraph(rule.instructions);}
    if(snapshot.financePolicy){paragraph(`Demo financial policy: ${snapshot.financePolicy.provisionHours} hours provision after acceptance. Funds remain subject to disputes and holds. The next milestone starts on approval. Wallet withdrawals simulate outcomes only; no bank transfer occurs.`,{size:10,color:theme.purple});}
    section('02','Milestones & due dates');
    paragraph('The scope below is the signed agreement. Scheduled dates show the current project record; approved changes are listed separately.',{size:9,gap:12});
    milestones.forEach((milestone,index)=>{
      const titleLines=wrapped(`${String(index+1).padStart(2,'0')}  ${milestone.title || 'Untitled milestone'}`,width-150,11,true);
      ensure(titleLines.length*17+94);
      const titleHeight=titleLines.length*17+18;
      doc.save().roundedRect(left,y,width,titleHeight,8).fill(theme.surface).restore();
      titleLines.forEach((text,i)=>line(text,left+12,y+10+i*17,11,theme.text,true));
      font(true,10);line(money(milestone.amount,snapshot.currency),left+width-12-doc.widthOfString(money(milestone.amount,snapshot.currency)),y+12,10,theme.purple,true);
      y+=titleHeight+10;
      paragraph(milestone.description || 'No additional scope description.',{size:9,gap:8,indent:12});
      const live=liveMilestones.find(m=>milestone._id && String(m._id)===String(milestone._id)) || liveMilestones[index];
      // The first countdown begins at completion of both signatures. Later dates are not projected before release.
      const scheduled=validDate(live?.dueDate) ? live.dueDate : validDate(milestone.dueDate) ? milestone.dueDate : index===0 ? schedule.plusDays(completedAt,milestone.durationDays) : null;
      const agreed=validDate(milestone.dueDate) ? `Fixed agreed date: ${date(milestone.dueDate)}` : milestone.durationDays ? `${milestone.durationDays} calendar days ${index===0 ? 'after both signatures' : `after milestone ${index} ${snapshot.financePolicy?'approval':'release'}`}` : 'No duration recorded';
      paragraph(`Scheduled due date: ${date(scheduled)}\nAgreed deadline: ${agreed}`,{size:9,color:theme.purple,indent:12,gap:12});
      if(milestone.deliverables?.length)paragraph(`Deliverables & references:\n${milestone.deliverables.map(item=>`${item.name || 'Reference'}: ${item.url || 'Not recorded'}`).join('\n')}`,{size:8,indent:12,gap:12});
      rule();
    });
    section('03','Deadline rules');
    paragraph(`The first milestone countdown begins after both signatures. Each later milestone countdown begins after the preceding milestone ${snapshot.financePolicy?'approval':'release'} is recorded. A fixed agreed due date takes precedence. Extensions require the client's recorded approval.`,{size:9});
    section('04','Agreement terms');
    paragraph(snapshot.terms || 'No agreement text recorded.');
    // Keep both signatures together. Do not synthesize cursive writing or a cryptographic signature.
    const cardWidth=(width-16)/2;
    const signatureLines=[wrapped(agreement.clientSignature,cardWidth-32,17,true),wrapped(agreement.freelancerSignature,cardWidth-32,17,true)];
    const signatureHeight=Math.max(...signatureLines.map(lines=>lines.length))*23+95;
    ensure(signatureHeight+100);
    section('05','Recorded participant signatures');
    [{role:'CLIENT',name:snapshot.client,signature:signatureLines[0],at:agreement.clientSignedAt},{role:'FREELANCER',name:snapshot.freelancer,signature:signatureLines[1],at:agreement.signedAt}].forEach((person,index)=>{
      const x=left+index*(cardWidth+16);
      doc.save().roundedRect(x,y,cardWidth,signatureHeight,10).fillAndStroke(theme.surface,theme.border).restore();
      line(person.role,x+16,y+16,8,theme.purple,true);
      person.signature.forEach((text,i)=>line(text,x+16,y+39+i*23,17,theme.text,true));
      const baseline=y+39+Math.max(...signatureLines.map(lines=>lines.length))*23;
      doc.save().moveTo(x+16,baseline).lineTo(x+cardWidth-16,baseline).strokeColor(theme.accent).lineWidth(.8).stroke().restore();
      line('Authenticated typed signature',x+16,baseline+12,8,theme.muted);
      wrapped(stamp(person.at),cardWidth-32,8).forEach((text,i)=>line(text,x+16,baseline+29+i*11,8,theme.green));
    });
    y+=signatureHeight+16;
    paragraph(`Both signatures completed: ${stamp(completedAt)}`,{size:9,color:theme.green,gap:10});
    paragraph('These are authenticated typed signature records, not certificate-based PDF digital signatures. Escrow ledger release does not verify a bank payout.',{size:8,gap:14});
    const amendments=liveMilestones.flatMap(m=>[
      ...(m.changeRequests || []).filter(r=>r.status==='APPROVED').map(r=>({title:`${m.title}: approved scope change`,body:`${r.title}\n${r.proposedChange}\nReason: ${r.reason}\nImpact: ${r.impact || 'None recorded'}\nRequested by ${r.requestedRole} on ${stamp(r.requestedAt)}\nApproved by the other participant on ${stamp(r.reviewedAt)}`})),
      ...(m.deadlineExtensions || []).filter(r=>r.status==='APPROVED').map(r=>({title:`${m.title}: approved deadline extension`,body:`Previous deadline: ${stamp(r.previousDueDate)}\nNew deadline: ${stamp(r.requestedDueDate)}\nReason: ${r.reason}\nClient approval: ${stamp(r.reviewedAt)}`}))
    ]);
    if(amendments.length){section('06','Subsequent approved amendments');paragraph('The original signed scope is preserved. These later decisions were recorded by authenticated project participants.',{size:9});amendments.forEach(item=>{ensure(60);paragraph(item.title,{bold:true,color:theme.purple,size:11,gap:8});paragraph(item.body,{size:9});rule();});}
    section(amendments.length ? '07' : '06','Agreement reference');
    paragraph(`Signed snapshot SHA-256:\n${createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')}`,{size:8,gap:0});
    const pages=doc.bufferedPageRange();
    for(let page=0;page<pages.count;page++){
      doc.switchToPage(page);
      pageHeader();
      doc.save().moveTo(left,doc.page.height-42).lineTo(left+width,doc.page.height-42).strokeColor(theme.border).lineWidth(.6).stroke().restore();
      line(options.preview ? 'JustfAI / DESIGN PREVIEW - NOT AN EXECUTED AGREEMENT' : 'JustfAI / Project agreement',left,doc.page.height-29,7,theme.muted);
      line(`${page+1} / ${pages.count}`,left+width-28,doc.page.height-29,8,theme.purple);
    }
    doc.end();
  });
}
module.exports={render};
