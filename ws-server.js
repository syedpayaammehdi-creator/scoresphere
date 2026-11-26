'use strict';
const http   = require('http');
const {createHash} = require('crypto');
const fs     = require('fs');
const path   = require('path');

const PORT     = process.env.PORT || 8080;
const WS_GUID  = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const ROOT     = __dirname;
const MIME     = {'.html':'text/html','.js':'application/javascript','.css':'text/css',
                  '.json':'application/json','.ttf':'font/ttf','.woff2':'font/woff2',
                  '.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg',
                  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const MAX_WS_BUFFER = 1024*1024;

// ── WebSocket protocol ────────────────────────────────────────
function wsHandshake(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return false; }
  const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  return true;
}

function wsDecode(buf) {
  const msgs = []; let off = 0;
  while (off + 2 <= buf.length) {
    const op = buf[off] & 0x0f, masked = (buf[off+1]>>7)&1;
    let plen = buf[off+1] & 0x7f, ho = off + 2;
    if (plen === 126) { if (ho+2 > buf.length) break; plen = buf.readUInt16BE(ho); ho+=2; }
    else if (plen === 127) { if (ho+8 > buf.length) break; plen = Number(buf.readBigUInt64BE(ho)); ho+=8; }
    const mk = ho; if (masked) ho+=4;
    if (ho+plen > buf.length) break;
    if (op === 8) { msgs.push(null); off=ho+plen; break; }
    if (op === 1 || op === 2) {
      const pay = Buffer.alloc(plen);
      for (let i=0;i<plen;i++) pay[i] = masked ? buf[ho+i]^buf[mk+(i&3)] : buf[ho+i];
      msgs.push(pay.toString('utf8'));
    }
    off = ho+plen;
  }
  return { msgs, rem: buf.slice(off) };
}

function wsEncode(obj) {
  const pay = Buffer.from(typeof obj==='string'?obj:JSON.stringify(obj));
  const L=pay.length;
  let hdr;
  if (L<126)       hdr=Buffer.from([0x81,L]);
  else if(L<65536) { hdr=Buffer.alloc(4);hdr[0]=0x81;hdr[1]=126;hdr.writeUInt16BE(L,2); }
  else             { hdr=Buffer.alloc(10);hdr[0]=0x81;hdr[1]=127;hdr.writeBigUInt64BE(BigInt(L),2); }
  return Buffer.concat([hdr,pay]);
}

function send(socket, msg) {
  if (!socket||socket.destroyed) return;
  try { socket.write(wsEncode(msg)); } catch(e){}
}

function broadcast(room, msg, except) {
  const frame = wsEncode(msg);
  for (const p of room.players)
    if (p.socket && !p.socket.destroyed && p.socket!==except)
      try { p.socket.write(frame); } catch(e){}
}

function cleanName(raw, fallback) {
  const n = String(raw||'').replace(/[^A-Za-z0-9_ -]/g,'').trim().slice(0,16);
  return n || fallback;
}

// ── Global chat ───────────────────────────────────────────────
const chatSockets = new Set();
const chatHistory = [];
const CHAT_HISTORY_MAX = 50;
const CHAT_MIN_INTERVAL_MS = 800;

const BAD_WORDS = [
  'fuck','shit','bitch','asshole','bastard','cunt','dick','piss','pussy',
  'slut','whore','nigger','nigga','faggot','fag','retard','cock','twat',
  'wanker','douche','damn','crap'
];
const BAD_WORD_RE = new RegExp('\\b(' + BAD_WORDS.join('|') + ')\\b', 'gi');
function filterProfanity(text) {
  return text.replace(BAD_WORD_RE, m => m[0] + '*'.repeat(Math.max(1, m.length-1)));
}

function broadcastChat(msg) {
  const frame = wsEncode(msg);
  for (const s of chatSockets)
    if (!s.destroyed) try { s.write(frame); } catch(e){}
}

// ── 5v5 rooms ─────────────────────────────────────────────────
const rooms = new Map();
let rid = 1;
const ROOM_MAX_PLAYERS = 10;
const BOT_NAMES = ['NOVA','KIRA','AXEL','SORA','ZINC','BYTE','VEGA','ECHO','HAWK','LYNX'];
let bni = 0;

function mkRoom() {
  const r = {id:'r'+(rid++), maxP:ROOM_MAX_PLAYERS, players:[], state:'lobby', fillTimer:null};
  rooms.set(r.id, r);
  return r;
}

function findLobby() {
  for (const r of rooms.values())
    if (r.state==='lobby' && r.players.length < r.maxP) return r;
  return null;
}

function startBot(room, p) {
  let kills=0;
  function tick() {
    if (room.state!=='playing') return;
    kills+=Math.floor(Math.random()*2);
    broadcast(room,{type:'ally_kills',slot:p.slot,kills,hp:70+Math.floor(Math.random()*30)});
    p.timer=setTimeout(tick,4000+Math.random()*7000);
  }
  p.timer=setTimeout(tick,2000+Math.random()*5000);
}

function fillBots(room) {
  while (room.players.length < room.maxP) {
    const slot=room.players.length;
    room.players.push({slot,name:BOT_NAMES[bni++%BOT_NAMES.length],socket:null,isBot:true,timer:null});
  }
}

function tryStart(room) {
  if (room.state!=='lobby'||room.players.length===0) return;
  if (room.fillTimer){clearTimeout(room.fillTimer);room.fillTimer=null;}
  fillBots(room);
  room.state='playing';
  const list=room.players.map(p=>({slot:p.slot,name:p.name,isBot:p.isBot}));
  for (const p of room.players) {
    if (p.socket) send(p.socket,{type:'start',yourSlot:p.slot,players:list});
    if (p.isBot) startBot(room,p);
  }
}

function joinRoom(socket, name) {
  const room = findLobby() || mkRoom();
  const slot=room.players.length;
  const p={slot,name,socket,isBot:false,timer:null};
  socket._room=room; socket._player=p;
  room.players.push(p);
  broadcast(room,{type:'joined',slot,name},socket);
  send(socket,{type:'lobby',roomId:room.id,yourSlot:slot,players:room.players.map(q=>({slot:q.slot,name:q.name,isBot:q.isBot}))});
  // Start immediately if full, else wait 20s for more humans before filling with bots
  if (room.players.length>=room.maxP) tryStart(room);
  else if (!room.fillTimer) room.fillTimer=setTimeout(()=>tryStart(room),20000);
}

// ── Message handler ───────────────────────────────────────────
function handle(socket, raw) {
  let msg; try{msg=JSON.parse(raw);}catch(e){return;}
  const room=socket._room, player=socket._player;
  switch(msg.type) {
    case 'join':
      if (!room) joinRoom(socket, cleanName(msg.name,'PILOT'));
      break;
    case 'ally_kills':
      if (room&&player) broadcast(room,{type:'ally_kills',slot:player.slot,kills:msg.kills,hp:msg.hp},socket);
      break;

    case 'chat_join': {
      socket._chatName = cleanName(msg.name, 'PILOT'+Math.floor(Math.random()*9999));
      chatSockets.add(socket);
      send(socket,{type:'chat_history',messages:chatHistory});
      broadcastChat({type:'chat_presence',count:chatSockets.size});
      break;
    }
    case 'chat_msg': {
      if (!socket._chatName) break;
      const now = Date.now();
      if (socket._lastChatAt && now-socket._lastChatAt < CHAT_MIN_INTERVAL_MS) break;
      let text = String(msg.text||'').slice(0,300).trim();
      if (!text) break;
      socket._lastChatAt = now;
      text = filterProfanity(text);
      const entry = {user:socket._chatName, text, ts:now};
      chatHistory.push(entry);
      if (chatHistory.length>CHAT_HISTORY_MAX) chatHistory.shift();
      broadcastChat({type:'chat_msg', user:entry.user, text:entry.text, ts:entry.ts});
      break;
    }
    case 'chat_leave':
      chatSockets.delete(socket);
      broadcastChat({type:'chat_presence',count:chatSockets.size});
      break;

    case 'ping': send(socket,{type:'pong'}); break;
  }
}

// ── Disconnect ────────────────────────────────────────────────
function onClose(socket) {
  if (chatSockets.has(socket)) {
    chatSockets.delete(socket);
    broadcastChat({type:'chat_presence',count:chatSockets.size});
  }
  const room=socket._room, player=socket._player;
  if (!room||!player) return;
  player.socket=null;
  broadcast(room,{type:'left',slot:player.slot});
  if (!room.players.some(p=>p.socket)) {
    room.players.forEach(p=>{if(p.timer){clearTimeout(p.timer);p.timer=null;}});
    if(room.fillTimer)clearTimeout(room.fillTimer);
    rooms.delete(room.id);
  }
}

// ── HTTP + WS server ──────────────────────────────────────────
const server = http.createServer((req,res)=>{
  let url=req.url.split('?')[0]; if(url==='/')url='/index.html';
  const full=path.resolve(ROOT,'.'+url);
  const rel=path.relative(ROOT,full);
  // Only files inside ROOT, and never dotfiles/dot-dirs (e.g. .git once cloned onto a server)
  if(!full.startsWith(ROOT+path.sep)||rel.split(path.sep).some(seg=>seg.startsWith('.'))){res.writeHead(403);res.end();return;}
  fs.readFile(full,(err,data)=>{
    if(err){res.writeHead(404);res.end('404');return;}
    res.writeHead(200,{'Content-Type':MIME[path.extname(full)]||'application/octet-stream'});
    res.end(data);
  });
});

server.on('upgrade',(req,socket)=>{
  if(!wsHandshake(req,socket))return;
  socket._wsBuffer=Buffer.alloc(0);
  socket._room=null; socket._player=null;
  socket.on('data',chunk=>{
    socket._wsBuffer=Buffer.concat([socket._wsBuffer,chunk]);
    if(socket._wsBuffer.length>MAX_WS_BUFFER){socket.destroy();return;}
    const {msgs,rem}=wsDecode(socket._wsBuffer);
    socket._wsBuffer=rem;
    for(const m of msgs){if(m===null){socket.destroy();return;}handle(socket,m);}
  });
  socket.on('close',()=>onClose(socket));
  socket.on('error',()=>{try{socket.destroy();}catch(e){}});
});

server.listen(PORT,()=>console.log('Stellar Assault server → http://localhost:'+PORT));
