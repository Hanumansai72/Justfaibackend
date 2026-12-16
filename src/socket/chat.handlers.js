const chat=require('../services/chat.service');
const work=require('../services/workWorkflow.service');
const Message=require('../models/Chat/Message.model');
const room=id=>'project:'+id;
async function presence(io,projectId){const sockets=await io.in(room(projectId)).fetchSockets();const onlineUsers=[...new Set(sockets.map(s=>s.data.userId).filter(Boolean))];io.to(room(projectId)).emit('presence:update',{projectId,onlineUsers});return onlineUsers;}
function registerChat(io,socket){
 let budget=180,reset=Date.now()+60000;
 socket.use(([event],next)=>{if(Date.now()>reset){budget=180;reset=Date.now()+60000;}if(--budget<0)return next(new Error('Chat rate limit reached.'));if(socket.data.expiresAt && Date.now()>=socket.data.expiresAt){socket.disconnect(true);return;}next();});
 const safe=(handler)=>(payload={},callback)=>Promise.resolve().then(()=>handler(payload)).then(result=>{if(typeof callback==='function')callback(result || {success:true});}).catch(error=>{if(typeof callback==='function')callback({error:error.status ? error.message : 'Chat action failed. Please retry.'});});
 const authorize=async projectId=>work.context({id:socket.data.userId,role:socket.data.role,tokenVersion:socket.data.tokenVersion || 0},projectId);
 const user={id:socket.data.userId,role:socket.data.role,tokenVersion:socket.data.tokenVersion || 0};
 socket.on('join_project',safe(async({projectId})=>{await authorize(projectId);await socket.join(room(projectId));const onlineUsers=await presence(io,projectId);await Message.updateMany({projectId,senderId:{$ne:user.id},status:'sent'},{$set:{status:'delivered'}});socket.to(room(projectId)).emit('messages:delivered',{projectId,recipientId:user.id});return {success:true,onlineUsers};}));
 socket.on('leave_project',safe(async({projectId})=>{if(!socket.rooms.has(room(projectId)))return;socket.to(room(projectId)).emit('typing:stop',{projectId,userId:user.id});await socket.leave(room(projectId));await presence(io,projectId);}));
 socket.on('send_message',safe(async({projectId,...body})=>{const online=(await io.in(room(projectId)).fetchSockets()).some(s=>s.data.userId!==user.id);const result=await chat.send(user,projectId,body,[],online);if(result.created)io.to(room(projectId)).emit('message:new',result.message);return {success:true,message:result.message};}));
 let lastTyping=0;
 socket.on('typing:start',safe(async({projectId})=>{if(!socket.rooms.has(room(projectId)) || Date.now()-lastTyping<1000)return;lastTyping=Date.now();await authorize(projectId);socket.to(room(projectId)).emit('typing:start',{projectId,userId:user.id,userName:socket.data.name});}));
 socket.on('typing:stop',safe(async({projectId})=>{if(!socket.rooms.has(room(projectId)))return;socket.to(room(projectId)).emit('typing:stop',{projectId,userId:user.id});}));
 socket.on('mark_read',safe(async({projectId,through})=>{if(!socket.rooms.has(room(projectId)))throw Object.assign(new Error('Join the project before marking messages read.'),{status:403});const receipt=await chat.read(user,projectId,through);if(receipt.through)socket.to(room(projectId)).emit('messages:read',receipt);return {success:true,...receipt};}));
 socket.on('disconnecting',()=>{const projects=[...socket.rooms].filter(name=>name.startsWith('project:')).map(name=>name.slice(8));for(const projectId of projects)socket.to(room(projectId)).emit('typing:stop',{projectId,userId:user.id});socket.once('disconnect',()=>{for(const projectId of projects)presence(io,projectId).catch(()=>{});});});
}
module.exports={registerChat,presence};
