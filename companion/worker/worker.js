import { DurableObject } from "cloudflare:workers";

const headers = {"Cache-Control":"no-store","Content-Type":"application/json","X-Content-Type-Options":"nosniff"};
const empty = status => new Response(null,{status,headers});
const json = (value,status=200,extra={}) => new Response(JSON.stringify(value),{status,headers:{...headers,...extra}});

export class Snapshot extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.sql=ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS latest (id INTEGER PRIMARY KEY, body TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS backup_meta (id INTEGER PRIMARY KEY, seq INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS backup_chunks (idx INTEGER PRIMARY KEY, body TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS push_devices (token TEXT PRIMARY KEY, mode TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS commands (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS replies (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)");
  }
  registerPush(token,mode){return this.ctx.storage.transactionSync(()=>{
    const exists=this.sql.exec("SELECT 1 FROM push_devices WHERE token=?",token).toArray().length;
    if(!exists && this.sql.exec("SELECT count(*) AS n FROM push_devices").toArray()[0].n>=20)return false;
    this.sql.exec("INSERT OR REPLACE INTO push_devices (token,mode) VALUES (?,?)",token,mode);return true;
  });}
  pushDevices(){return this.sql.exec("SELECT token,mode FROM push_devices LIMIT 20").toArray();}
  removePush(token){this.sql.exec("DELETE FROM push_devices WHERE token=?",token);}
  read(){return this.sql.exec("SELECT body FROM latest WHERE id = 1").toArray()[0]?.body ?? null;}
  write(body){this.sql.exec("INSERT OR REPLACE INTO latest (id,body) VALUES (1,?)",body);}
  readBackup(){
    let meta=this.sql.exec("SELECT seq FROM backup_meta WHERE id=1").toArray()[0];
    if(!meta)return null;
    return {seq:meta.seq,body:this.sql.exec("SELECT body FROM backup_chunks ORDER BY idx").toArray().map(x=>x.body).join("")};
  }
  writeBackup(seq,body){
    return this.ctx.storage.transactionSync(()=>{
      let old=this.sql.exec("SELECT seq FROM backup_meta WHERE id=1").toArray()[0];
      if(old && seq<=old.seq)return false;
      this.sql.exec("DELETE FROM backup_chunks");
      for(let i=0;i<body.length;i+=200000)this.sql.exec("INSERT INTO backup_chunks (idx,body) VALUES (?,?)",i/200000,body.slice(i,i+200000));
      this.sql.exec("INSERT OR REPLACE INTO backup_meta (id,seq) VALUES (1,?)",seq);
      return true;
    });
  }
  addCommand(body){
    return this.ctx.storage.transactionSync(()=>{
      if(this.sql.exec("SELECT count(*) AS n FROM commands").toArray()[0].n>=100)return 0;
      this.sql.exec("INSERT INTO commands (body) VALUES (?)",body);
      return this.sql.exec("SELECT last_insert_rowid() AS id").toArray()[0].id;
    });
  }
  addReply(body){return this.ctx.storage.transactionSync(()=>{if(this.sql.exec("SELECT count(*) AS n FROM replies").toArray()[0].n>=100)return 0;this.sql.exec("INSERT INTO replies (body) VALUES (?)",body);return this.sql.exec("SELECT last_insert_rowid() AS id").toArray()[0].id;});}
  getReplies(){return this.sql.exec("SELECT id,body FROM replies ORDER BY id LIMIT 100").toArray().map(x=>({id:x.id,body:JSON.parse(x.body)}));}
  deleteReply(id){this.sql.exec("DELETE FROM replies WHERE id=?",id);}
  getCommands(){return this.sql.exec("SELECT id,body FROM commands ORDER BY id LIMIT 100").toArray().map(x=>({id:x.id,body:JSON.parse(x.body)}));}
  deleteCommand(id){this.sql.exec("DELETE FROM commands WHERE id=?",id);}
}

async function readJson(request,limit){
  if(Number(request.headers.get("Content-Length"))>limit)return {error:413};
  if(!request.body)return {error:400};
  let reader=request.body.getReader(), bytes=new Uint8Array(limit),size=0;
  while(true){let {done,value}=await reader.read();if(done)break;if(size+value.length>limit){await reader.cancel();return {error:413};}bytes.set(value,size);size+=value.length;}
  try{let body=new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,size));JSON.parse(body);return {body};}catch{return {error:400};}
}
function base64url(bytes){let raw="";for(const byte of bytes)raw+=String.fromCharCode(byte);return btoa(raw).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
async function bodyEtag(body){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(body));
  return '"'+Array.from(new Uint8Array(digest).slice(0,16),b=>b.toString(16).padStart(2,"0")).join("")+'"';
}
function etagMatches(header,etag){
  if(!header)return false;
  const trimmed=header.trim();
  if(trimmed==="*")return true;
  return trimmed.split(",").some(part=>part.trim().replace(/^W\//,"")===etag);
}
async function fcmAccess(env){
  if(!env.FCM_CLIENT_EMAIL || !env.FCM_PRIVATE_KEY || !env.FCM_PROJECT_ID)throw new Error("FCM is not configured");
  const enc=new TextEncoder(), now=Math.floor(Date.now()/1000);
  const header=base64url(enc.encode(JSON.stringify({alg:"RS256",typ:"JWT"})));
  const claim=base64url(enc.encode(JSON.stringify({iss:env.FCM_CLIENT_EMAIL,scope:"https://www.googleapis.com/auth/firebase.messaging",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600})));
  const der=Uint8Array.from(atob(env.FCM_PRIVATE_KEY.replace(/-----[^-]+-----/g,"").replace(/\s/g,"")),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey("pkcs8",der,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const signed=header+"."+claim, sig=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,enc.encode(signed));
  const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:signed+"."+base64url(new Uint8Array(sig))})});
  if(!response.ok)throw new Error("FCM authorization failed");return (await response.json()).access_token;
}
async function pushAll(store,env,type){
 const access=await fcmAccess(env), devices=await store.pushDevices();let failed=false;
 for(const device of devices){if(type==="message" && device.mode!=="jaanu")continue;
  const response=await fetch("https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(env.FCM_PROJECT_ID)+"/messages:send",{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({message:{token:device.token,data:{type},android:{priority:"high",ttl:"86400s"}}})});
  if(!response.ok){const details=await response.json().catch(()=>({}));const code=details.error?.details?.find(x=>x.errorCode)?.errorCode;if(code==="UNREGISTERED")await store.removePush(device.token);else failed=true;}
 }
 return !failed;
}
async function handle(request,env){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  if(!["/status","/backup","/commands","/replies","/push/register","/push/send"].includes(path))return empty(404);
  if(path.startsWith("/push/") && method!=="PUT")return empty(405);
  if(!path.startsWith("/push/") && ((path==="/commands" || path==="/replies") ? !["GET","PUT","DELETE"].includes(method) : !["GET","PUT"].includes(method)))return empty(405);
  const token=path==="/push/register" ? env.READ_TOKEN : path==="/push/send" ? env.PUSH_TOKEN : path==="/replies" && method==="PUT" ? env.READ_TOKEN : path==="/commands" && method==="PUT" ? env.COMMAND_TOKEN : path!=="/commands" && path!=="/replies" && method==="GET" ? env.READ_TOKEN : env.WRITE_TOKEN;
  if(!token || !env.READ_TOKEN || !env.WRITE_TOKEN || env.READ_TOKEN===env.WRITE_TOKEN || (path==="/commands" && method==="PUT" && (token===env.READ_TOKEN || token===env.WRITE_TOKEN)))return empty(403);
  if(path==="/push/send" && (!env.PUSH_TOKEN || env.PUSH_TOKEN===env.READ_TOKEN || env.PUSH_TOKEN===env.WRITE_TOKEN || env.PUSH_TOKEN===env.COMMAND_TOKEN))return empty(403);
  const encoder=new TextEncoder(),expected=encoder.encode("Bearer "+token),actual=encoder.encode(request.headers.get("Authorization")||"");
  if(actual.length!==expected.length || !crypto.subtle.timingSafeEqual(actual,expected))return empty(403);
  const store=env.SNAPSHOT.get(env.SNAPSHOT.idFromName("latest"));
  if(path==="/push/register"){
    const data=await readJson(request,4096);if(data.error)return empty(data.error);const item=JSON.parse(data.body);
    if(typeof item.token!=="string" || item.token.length<40 || item.token.length>512 || !/^[A-Za-z0-9_:\-]+$/.test(item.token) || !["jaanu","vadu"].includes(item.mode))return empty(400);
    return await store.registerPush(item.token,item.mode)?empty(204):empty(429);
  }
  if(path==="/push/send"){
    const data=await readJson(request,1024);if(data.error)return empty(data.error);const item=JSON.parse(data.body);
    if(!["message","update"].includes(item.type))return empty(400);
    return await pushAll(store,env,item.type)?empty(204):empty(503);
  }
  if(path==="/status"){
    if(method==="GET"){
      const body=await store.read();
      if(body===null)return empty(404);
      const etag=await bodyEtag(body);
      if(etagMatches(request.headers.get("If-None-Match"),etag))return new Response(null,{status:304,headers:{...headers,ETag:etag}});
      return new Response(body,{headers:{...headers,ETag:etag}});
    }
    const data=await readJson(request,500000);if(data.error)return empty(data.error);await store.write(data.body);return empty(204);
  }
  if(path==="/backup"){
    if(method==="GET"){const item=await store.readBackup();return item===null?empty(404):new Response(item.body,{headers:{...headers,"X-Sequence":String(item.seq)}});}
    const raw=request.headers.get("X-Sequence")||"";
    if(!/^[1-9][0-9]{0,15}$/.test(raw) || !Number.isSafeInteger(Number(raw)))return empty(400);
    const data=await readJson(request,5000000);if(data.error)return empty(data.error);
    return (await store.writeBackup(Number(raw),data.body))?empty(204):empty(409);
  }
  if(path==="/replies"){
    if(method==="GET")return json(await store.getReplies());
    if(method==="DELETE"){const raw=url.searchParams.get("id")||"";if(!/^[1-9][0-9]{0,15}$/.test(raw)||!Number.isSafeInteger(Number(raw)))return empty(400);await store.deleteReply(Number(raw));return empty(204);}
    const data=await readJson(request,4096);if(data.error)return empty(data.error);const id=await store.addReply(data.body);return id?json({id},201):empty(429);
  }
  if(method==="GET")return json(await store.getCommands());
  if(method==="DELETE"){
    const raw=url.searchParams.get("id")||"";
    if(!/^[1-9][0-9]{0,15}$/.test(raw) || !Number.isSafeInteger(Number(raw)))return empty(400);
    await store.deleteCommand(Number(raw));return empty(204);
  }
  const data=await readJson(request,16000);if(data.error)return empty(data.error);
  const id=await store.addCommand(data.body);return id?json({id},201):empty(429);
}
export default {async fetch(request,env){try{return await handle(request,env);}catch{return empty(503);}}};
