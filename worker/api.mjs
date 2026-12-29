export function handler(assets) {
 const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const snapshot=async(db,b)=>{const r=await db.prepare('SELECT version,data FROM branch_state WHERE branch=?').bind(b).first();return r?{version:r.version,data:JSON.parse(r.data)}:{version:0,data:null}};
 const valid=(d)=>d&&typeof d==='object'&&!Array.isArray(d)&&['menu','stock','orders','expenses','purchases'].every(k=>Array.isArray(d[k])&&d[k].length<=10000)&&Number.isSafeInteger(d.next)&&d.next>=1001;
 const roles=['manager','waiter','kitchen','cashier'],branches=['Baniyatar','Samakhusi'],methods=['Cash','Fonepay QR','eSewa','Khalti','Card','Bank transfer'];
 const copy=x=>JSON.parse(JSON.stringify(x));
 const hash=async e=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(e)))).map(x=>x.toString(16).padStart(2,'0')).join('');
 async function identity(request,db){
  const id=request.headers.get('oai-authenticated-user-id'),email=(request.headers.get('oai-authenticated-user-email')||'').trim().toLowerCase();
  if(!id||!email)return null;
  if(await hash(email)===assets.ownerHash)return {email,name:'Owner',role:'owner',branch:'All'};
  const e=await db.prepare('SELECT name,email,role,branch,active FROM employees WHERE email=?').bind(email).first();
  return e?.active===1?e:null;
 }
 const canBranch=(u,b)=>u.role==='owner'||u.branch===b;
 function project(p,u){
  if(u.role==='owner'||u.role==='manager')return p;
  const d=copy(p.data||assets.seed);
  d.stock=[];d.expenses=[];d.purchases=[];
  d.menu=u.role==='kitchen'?[]:d.menu.map(({recipe,...m})=>m);
  d.orders=d.orders.filter(o=>u.role==='cashier'||(u.role==='waiter'&&!o.paid)||(u.role==='kitchen'&&['Pending','Preparing','Ready'].includes(o.status))).map(o=>{
   const {cost,...order}=o;order.items=o.items.map(({recipe,...item})=>item);
   if(u.role==='kitchen'){delete order.total;delete order.method;delete order.paymentRequest;delete order.paidAt;order.items=order.items.map(({price,...item})=>item)}
   return order;
  });return {version:p.version,data:d};
 }
 async function write(db,b,v,d){const serialized=JSON.stringify(d);if(serialized.length>900000)throw Error('Snapshot too large');let r=v===0?await db.prepare('INSERT INTO branch_state (branch,version,data) VALUES (?,1,?) ON CONFLICT(branch) DO NOTHING').bind(b,serialized).run():await db.prepare('UPDATE branch_state SET version=version+1,data=?,updated_at=CURRENT_TIMESTAMP WHERE branch=? AND version=?').bind(serialized,b,v).run();return r.meta.changes===1}
 function action(d,a,u){
  const allowed={waiter:['order','serve'],kitchen:['advance','serve'],cashier:['order','pay'],owner:['order','advance','serve','pay','request'],manager:['order','advance','serve','pay']};
  if(!allowed[u.role]?.includes(a.action))return 'Permission denied';
  if(a.action==='order'){
   if(!['Dine-in','Takeaway','Delivery'].includes(a.type)||a.type==='Dine-in'&&!/^(?:[1-9]|1[0-2])$/.test(String(a.table))||!Array.isArray(a.items)||a.items.length<1||a.items.length>100)return 'Invalid order';
   let usage={},items=[],seen=new Set();
   for(let item of a.items){let m=d.menu.find(m=>m.id===item.id);if(!m||seen.has(item.id)||!Number.isInteger(item.qty)||item.qty<1||item.qty>100)return 'Invalid menu item or quantity';seen.add(item.id);let recipe=m.recipe||{};items.push({id:m.id,name:m.name,price:m.price,qty:item.qty,station:m.station,recipe:copy(recipe)});for(let [id,q] of Object.entries(recipe))usage[id]=(usage[id]||0)+q*item.qty}
   for(let [id,q] of Object.entries(usage)){let s=d.stock.find(s=>s.id==id);if(!s||s.qty+1e-8<q)return 'Insufficient stock: '+(s?.name||id)}
   let cost=0;for(let [id,q] of Object.entries(usage)){let s=d.stock.find(s=>s.id==id);s.qty-=q;cost+=s.cost*q}
   d.orders.push({id:d.next++,time:new Date().toISOString(),type:a.type,table:a.type==='Dine-in'?String(a.table):'—',items,total:items.reduce((s,m)=>s+m.price*m.qty,0),cost,status:'Pending',paid:false,source:'Staff POS',createdBy:u.name});
   return null;
  }
  let o=d.orders.find(x=>x.id===a.id);if(!o)return 'Order not found';
  if(a.action==='advance'){if(!['Pending','Preparing'].includes(o.status))return 'Order cannot be advanced';o.status=o.status==='Pending'?'Preparing':'Ready';o.preparedBy=u.name}
  if(a.action==='serve'){if(o.status!=='Ready')return 'Order not ready';o.status='Served';o.servedBy=u.name}
  if(a.action==='pay'){if(o.paid||!methods.includes(a.method))return 'Payment already recorded or invalid';o.paid=true;o.method=a.method;o.paidAt=new Date().toISOString();o.paidBy=u.name}
  return null;
 }
 return {async fetch(request,env){
  const u=new URL(request.url),p=u.pathname;
  if(p.startsWith('/api/')){
   try{
    const person=await identity(request,env.DB);if(!person)return json({error:'Sign in with an authorized restaurant account'},403);
    if(request.method!=='GET'&&(request.headers.get('origin')!==u.origin||!request.headers.get('content-type')?.startsWith('application/json')))return json({error:'Invalid request origin'},403);
    if(p==='/api/me'&&request.method==='GET')return json(person);
    if(p==='/api/employees'){
     if(person.role!=='owner')return json({error:'Owner access required'},403);
     if(request.method==='GET'){const r=await env.DB.prepare('SELECT email,name,role,branch,active FROM employees ORDER BY name').all();return json(r.results)}
     if(request.method==='POST'){let d=await request.json();let email=String(d.email||'').trim().toLowerCase(),name=String(d.name||'').trim();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!name||name.length>80||!roles.includes(d.role)||!branches.includes(d.branch)||email===person.email)return json({error:'Invalid employee details'},400);await env.DB.prepare('INSERT INTO employees (email,name,role,branch,active) VALUES (?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role,branch=excluded.branch,active=excluded.active,updated_at=CURRENT_TIMESTAMP').bind(email,name,d.role,d.branch,d.active===false?0:1).run();return json({ok:true})}
     return json({error:'Method not allowed'},405)
    }
    const branch=u.searchParams.get('branch');if(!branches.includes(branch))return json({error:'Invalid branch'},400);
    if(!canBranch(person,branch))return json({error:'Branch access denied'},403);
    if(p==='/api/state'){
     if(request.method==='GET')return json(project(await snapshot(env.DB,branch),person));
     if(request.method!=='PUT')return json({error:'Method not allowed'},405);
     if(!['owner','manager'].includes(person.role))return json({error:'Permission denied'},403);
     const raw=await request.text();if(raw.length>900000)return json({error:'Snapshot exceeds limit'},413);
     let v;try{v=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
     if(!Number.isSafeInteger(v.version)||v.version<0||!valid(v.data))return json({error:'Invalid snapshot'},400);
     if(!await write(env.DB,branch,v.version,v.data))return json(project(await snapshot(env.DB,branch),person),409);
     return json(project({version:v.version+1,data:v.data},person));
    }
    if(p==='/api/action'&&request.method==='POST'){
     let a=await request.json(),current=await snapshot(env.DB,branch);if(a.version!==current.version)return json(project(current,person),409);
     let d=copy(current.data||assets.seed);let msg=action(d,a,person);if(msg)return json({error:msg},msg==='Permission denied'?403:400);
     if(!await write(env.DB,branch,current.version,d))return json(project(await snapshot(env.DB,branch),person),409);
     return json(project({version:current.version+1,data:d},person))
    }
    return json({error:'Not found'},404)
   }catch(e){console.error('API operation failed',String(e));return json({error:'Database unavailable'},503)}
  }
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});
  if(p==='/'||p==='/index.html')return new Response(assets.html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  if(Object.prototype.hasOwnProperty.call(assets.qr,p)){const bytes=Uint8Array.from(atob(assets.qr[p]),c=>c.charCodeAt(0));return new Response(bytes,{headers:{'Content-Type':'image/png','Cache-Control':'public,max-age=86400'}})}
  return new Response('Not found',{status:404});
 }};
}
