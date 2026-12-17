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
    this.sql.exec("CREATE TABLE IF NOT EXISTS commands (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS replies (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)");
  }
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
async function handle(request,env){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  if(!["/status","/backup","/commands","/replies"].includes(path))return empty(404);
  if((path==="/commands" || path==="/replies") ? !["GET","PUT","DELETE"].includes(method) : !["GET","PUT"].includes(method))return empty(405);
  const token=path==="/replies" && method==="PUT" ? env.READ_TOKEN : path==="/commands" && method==="PUT" ? env.COMMAND_TOKEN : path!=="/commands" && path!=="/replies" && method==="GET" ? env.READ_TOKEN : env.WRITE_TOKEN;
  if(!token || !env.READ_TOKEN || !env.WRITE_TOKEN || env.READ_TOKEN===env.WRITE_TOKEN || (path==="/commands" && method==="PUT" && (token===env.READ_TOKEN || token===env.WRITE_TOKEN)))return empty(403);
  const encoder=new TextEncoder(),expected=encoder.encode("Bearer "+token),actual=encoder.encode(request.headers.get("Authorization")||"");
  if(actual.length!==expected.length || !crypto.subtle.timingSafeEqual(actual,expected))return empty(403);
  const store=env.SNAPSHOT.get(env.SNAPSHOT.idFromName("latest"));
  if(path==="/status"){
    if(method==="GET"){const body=await store.read();return body===null?empty(404):new Response(body,{headers});}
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
