// Node 24. Ejecuta el handler sin servidor, red ni credenciales reales.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
let serve;
let claimed=false;
let deleted=false;
const id='00000000-0000-0000-0000-000000000001';
const secret='a'.repeat(48);
const fake=async(url,init)=>{
 if(url.endsWith('/auth/v1/user'))return init.headers.Authorization==='Bearer valid'?Response.json({id}):new Response(null,{status:401});
 if(url.endsWith('/chat_claim')){
   assert.equal(JSON.parse(init.body).viewer,id);
   if(claimed)return Response.json(null);
   claimed=true;
   return Response.json('test/file.jpg');
 }
 if(url.endsWith('/chat_cleanup_authorized'))return Response.json(JSON.parse(init.body).candidate===secret);
 if(url.includes('/chat_purge?'))return init.method==='DELETE'?new Response(null,{status:204}):Response.json([{bucket:'chat-once',path:'test/file.jpg'}]);
 if(url.endsWith('/storage/v1/object/chat-once')&&init.method==='DELETE'){deleted=true;return Response.json([]);}
 if(url.endsWith('/chat-once/test/file.jpg'))return new Response('file');
 throw Error(url);
};
vm.runInNewContext(stripTypeScriptTypes(readFileSync('supabase/functions/chat-private/index.ts','utf8')),{
  Deno:{serve:fn=>{serve=fn},env:{get:()=> 'https://example.invalid'}},URL,Response,fetch:fake
});
const get=token=>serve(new Request('https://example.invalid/?id='+id,{headers:{authorization:'Bearer '+token}}));
assert.equal((await get('invalid')).status,401);
const both=await Promise.all([get('valid'),get('valid')]);
assert.deepEqual(both.map(r=>r.status).sort(),[200,410]);
const file=both.find(r=>r.ok);
assert.equal(file.headers.get('cache-control'),'private, no-store');
assert.equal(await file.text(),'file');
const post=key=>serve(new Request('https://example.invalid/',{method:'POST',headers:{'x-cleanup':key}}));
assert.equal((await post(secret+'x')).status,403);
assert.equal(deleted,false);
assert.equal((await post(secret)).status,204);
assert.equal(deleted,true);
console.log('OK · autenticación, dos solicitudes, respuesta sin caché y limpieza simulada');
