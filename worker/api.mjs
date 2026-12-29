export function handler(assets) {
 const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const snapshot=async(db,b)=>{const r=await db.prepare('SELECT version,data FROM branch_state WHERE branch=?').bind(b).first();return r?{version:r.version,data:JSON.parse(r.data)}:{version:0,data:null}};
 const valid=(d)=>d&&typeof d==='object'&&!Array.isArray(d)&&['menu','stock','orders','expenses','purchases'].every(k=>Array.isArray(d[k])&&d[k].length<=10000)&&(!d.shifts||Array.isArray(d.shifts)&&d.shifts.length<=10000)&&Number.isSafeInteger(d.next)&&d.next>=1001;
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
  d.stock=[];d.expenses=[];d.purchases=[];d.shifts=u.role==='cashier'?(d.shifts||[]).filter(x=>x.operator===u.email):[];
  d.menu=u.role==='kitchen'?[]:d.menu.map(({recipe,...m})=>m);
  d.orders=d.orders.filter(o=>u.role==='cashier'||(u.role==='waiter'&&!o.paid&&!['Cancelled','Merged'].includes(o.status))||(u.role==='kitchen'&&['Pending','Preparing','Ready'].includes(o.status))).map(o=>{
   const {cost,wasteCost,...order}=o;const cleanItem=({recipe,unitCost,...item})=>item;order.items=o.items.map(cleanItem);if(Array.isArray(o.kots))order.kots=o.kots.map(t=>({...t,items:t.items.map(cleanItem)}));
   if(u.role==='kitchen'){delete order.total;delete order.method;delete order.paymentRequest;delete order.paidAt;delete order.payments;delete order.activity;order.items=order.items.map(({price,...item})=>item);if(order.kots)order.kots=order.kots.map(t=>({...t,items:t.items.map(({price,...item})=>item)}))}
   return order;
  });return {version:p.version,data:d};
 }
 async function write(db,b,v,d){const serialized=JSON.stringify(d);if(serialized.length>900000)throw Error('Snapshot too large');let r=v===0?await db.prepare('INSERT INTO branch_state (branch,version,data) VALUES (?,1,?) ON CONFLICT(branch) DO NOTHING').bind(b,serialized).run():await db.prepare('UPDATE branch_state SET version=version+1,data=?,updated_at=CURRENT_TIMESTAMP WHERE branch=? AND version=?').bind(serialized,b,v).run();return r.meta.changes===1}
 const round=n=>Math.round((n+Number.EPSILON)*100)/100;
 const payments=o=>Array.isArray(o.payments)?o.payments:o.paid?[{amount:o.total,method:o.method||'Cash',time:o.paidAt||o.time,by:o.paidBy||'Staff'}]:[];
 const received=o=>round(payments(o).reduce((n,p)=>n+p.amount,0));
 function tickets(o){return Array.isArray(o.kots)&&o.kots.length?o.kots:(o.kots=[{id:1,status:o.status,items:copy(o.items),createdAt:o.time}])}
 function status(o){let k=tickets(o);o.status=['Pending','Preparing','Ready'].find(x=>k.some(t=>t.status===x))||'Served'}
 function recipeUsage(items){let usage={};for(let m of items)for(let [id,q] of Object.entries(m.recipe||{}))usage[id]=(usage[id]||0)+q*m.qty;return usage}
 function adjustStock(d,oldItems,newItems){
  const old=recipeUsage(oldItems),next=recipeUsage(newItems),ids=new Set([...Object.keys(old),...Object.keys(next)]);
  for(let id of ids){let stock=d.stock.find(s=>s.id==id),delta=(next[id]||0)-(old[id]||0);if(!stock||stock.qty+1e-8<delta)return 'Insufficient stock: '+(stock?.name||id)}
  for(let id of ids)d.stock.find(s=>s.id==id).qty-=(next[id]||0)-(old[id]||0);
  return null
 }
 function buildItems(d,input){if(!Array.isArray(input)||!input.length||input.length>100)return null;let items=[],seen=new Set();for(let item of input){let m=d.menu.find(m=>m.id===item.id);if(!m||seen.has(item.id)||!Number.isInteger(item.qty)||item.qty<1||item.qty>100)return null;seen.add(item.id);let recipe=m.recipe||{};let unitCost=Object.entries(recipe).reduce((n,[id,q])=>n+(d.stock.find(x=>x.id==id)?.cost||0)*q,0);items.push({id:m.id,name:m.name,price:m.price,qty:item.qty,station:m.station,recipe:copy(recipe),unitCost})}return items}
 const itemTotal=i=>round(i.reduce((n,m)=>n+m.price*m.qty,0));
 const amountValid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&Math.abs(round(n)-n)<1e-7&&n<=10000000;
 const openShift=(d,u)=>(d.shifts||[]).find(s=>s.operator===u.email&&s.status==='Open');
 function shiftTotals(d,s){const methods={};for(let o of d.orders)for(let p of payments(o))if(p.shiftId===s.id)methods[p.method]=round((methods[p.method]||0)+p.amount);return {methods,cash:methods.Cash||0,total:round(Object.values(methods).reduce((n,v)=>n+v,0))}}
 const itemCost=i=>i.reduce((n,m)=>n+(m.unitCost||0)*m.qty,0);
 const log=(o,u,kind,details)=>{(o.activity??=[]).push({kind,by:u.name,time:new Date().toISOString(),...details})};
 function action(d,a,u){
  const allowed={waiter:['order','append','edit','serve','transfer'],kitchen:['advance','serve'],cashier:['order','append','edit','pay','transfer','open_shift','close_shift'],owner:['order','append','edit','cancel','advance','serve','pay','request','transfer','merge','discount','open_shift','close_shift'],manager:['order','append','edit','cancel','advance','serve','pay','transfer','merge','discount','open_shift','close_shift']};
  if(!allowed[u.role]?.includes(a.action))return 'Permission denied';
  d.shifts??=[];
  if(a.action==='open_shift'){
   if(openShift(d,u))return 'Close your existing shift first';
   if(!amountValid(a.opening))return 'Invalid opening cash amount';
   d.shifts.push({id:crypto.randomUUID(),operator:u.email,name:u.name,status:'Open',openedAt:new Date().toISOString(),opening:round(a.opening)});return null
  }
  if(a.action==='close_shift'){
   let shift=openShift(d,u);if(!shift||shift.id!==a.shiftId)return 'No matching open shift for this account';
   if(!amountValid(a.counted))return 'Invalid counted cash amount';let t=shiftTotals(d,shift);
   shift.status='Closed';shift.closedAt=new Date().toISOString();shift.counted=round(a.counted);shift.expected=round(shift.opening+t.cash);shift.variance=round(shift.counted-shift.expected);shift.methods=t.methods;shift.received=t.total;return null
  }
  if(a.action==='order'){
   if(!['Dine-in','Takeaway','Delivery'].includes(a.type)||a.type==='Dine-in'&&!/^(?:[1-9]|1[0-2])$/.test(String(a.table)))return 'Invalid order';
   if(a.type==='Dine-in'&&d.orders.some(o=>!o.paid&&!['Cancelled','Merged'].includes(o.status)&&o.type==='Dine-in'&&String(o.table)===String(a.table)))return 'This table has an open bill. Add items to its existing order.';
   const items=buildItems(d,a.items);if(!items)return 'Invalid menu item or quantity';let error=adjustStock(d,[],items);if(error)return error;
   const time=new Date().toISOString(),o={id:d.next++,time,type:a.type,table:a.type==='Dine-in'?String(a.table):'—',items,total:itemTotal(items),cost:itemCost(items),status:'Pending',paid:false,payments:[],kots:[{id:1,status:'Pending',items:copy(items),createdAt:time}],source:u.role==='owner'&&a.source==='Guest QR'?'Guest QR':'Staff POS',createdBy:u.name};log(o,u,'order_created',{});d.orders.push(o);return null
  }
  let o=d.orders.find(x=>x.id===a.id);if(!o)return 'Order not found';
  if(['Cancelled','Merged'].includes(o.status))return 'Order is closed';
  if(['append','edit','cancel','transfer','merge','discount'].includes(a.action)&&(o.paid||received(o)>0))return 'Changes are locked after any payment has been recorded';
  if(['append','edit'].includes(a.action)&&o.discount?.amount>0)return 'Remove the discount before changing items';
  if(a.action==='discount'){
   const reason=String(a.reason||'').trim(),kind=a.kind,value=a.value,subtotal=itemTotal(o.items);
   if(reason.length<3||reason.length>300||!['fixed','percent'].includes(kind)||!amountValid(value)||kind==='percent'&&value>=100)return 'Invalid discount or reason';
   const amount=kind==='percent'?round(subtotal*value/100):round(value);if(amount>=subtotal)return 'Discount must be less than bill subtotal';
   o.subtotal=subtotal;o.total=round(subtotal-amount);o.discount={kind,value,amount,reason,by:u.name,time:new Date().toISOString()};log(o,u,amount?'discount_applied':'discount_removed',{amount,reason});return null
  }
  if(a.action==='transfer'){
   if(o.type!=='Dine-in'||!/^(?:[1-9]|1[0-2])$/.test(String(a.table))||String(o.table)===String(a.table))return 'Select a different valid table';
   if(d.orders.some(x=>x.id!==o.id&&!x.paid&&!['Cancelled','Merged'].includes(x.status)&&x.type==='Dine-in'&&String(x.table)===String(a.table)))return 'Destination is occupied. A manager can merge the bills instead.';
   const from=o.table;o.table=String(a.table);log(o,u,'table_transferred',{from,to:o.table});return null
  }
  if(a.action==='merge'){
   const target=d.orders.find(x=>x.id===a.targetId);
   if(!target||target.id===o.id||target.type!=='Dine-in'||o.type!=='Dine-in'||target.paid||received(target)>0||['Cancelled','Merged'].includes(target.status))return 'Select another unpaid dine-in bill';
   if(o.discount?.amount>0||target.discount?.amount>0)return 'Remove both discounts before merging bills';
   let sourceTickets=tickets(o),targetTickets=tickets(target),next=Math.max(...targetTickets.map(t=>t.id));
   for(let t of sourceTickets)targetTickets.push({...copy(t),id:++next,originalOrder:o.id,originalTicket:t.id});
   target.items.push(...copy(o.items));target.total=itemTotal(target.items);target.subtotal=target.total;target.cost=(target.cost||0)+(o.cost||0);status(target);log(target,u,'order_merged',{sourceOrder:o.id,sourceTable:o.table});
   o.status='Merged';o.mergedInto=target.id;o.mergedAt=new Date().toISOString();for(let t of sourceTickets){t.previousStatus=t.status;t.status='Merged'}log(o,u,'merged_into',{target:target.id,table:target.table});return null
  }
  if(a.action==='append'){
   const items=buildItems(d,a.items);if(!items)return 'Invalid menu item or quantity';let error=adjustStock(d,[],items);if(error)return error;
   let k=tickets(o);const id=Math.max(...k.map(t=>t.id))+1;k.push({id,status:'Pending',items:copy(items),createdAt:new Date().toISOString()});o.items.push(...items);o.total=itemTotal(o.items);o.subtotal=o.total;o.cost=(o.cost||0)+itemCost(items);status(o);log(o,u,'items_added',{ticket:id});return null
  }
  if(a.action==='edit'){
   let k=tickets(o);if(k.some(t=>t.status!=='Pending'))return 'Only entirely pending orders can be edited; add a new KOT for prepared orders';
   const items=buildItems(d,a.items);if(!items)return 'Invalid menu item or quantity';
   let error=adjustStock(d,o.items,items);if(error)return error;let id=Math.max(...k.map(t=>t.id))+1;o.items=items;o.total=itemTotal(items);o.subtotal=o.total;o.cost=itemCost(items);o.kots=[{id,status:'Pending',items:copy(items),createdAt:new Date().toISOString()}];o.status='Pending';log(o,u,'order_edited',{ticket:id});return null
  }
  if(a.action==='cancel'){
   const reason=String(a.reason||'').trim();if(reason.length<3||reason.length>300)return 'A cancellation reason (3–300 characters) is required';
   let k=tickets(o),pending=k.filter(t=>t.status==='Pending');let returned=pending.flatMap(t=>t.items);if(returned.length){let error=adjustStock(d,returned,[]);if(error)return error}
   const restoredCost=k.every(t=>t.status==='Pending')?(o.cost||0):itemCost(returned);o.wasteCost=Math.max(0,(o.cost||0)-restoredCost);o.cancelReason=reason;o.cancelledBy=u.name;o.cancelledAt=new Date().toISOString();for(let t of k){t.previousStatus=t.status;t.status='Cancelled'}o.status='Cancelled';log(o,u,'order_cancelled',{reason,restoredItems:returned.length});return null
  }
  if(a.action==='advance'||a.action==='serve'){
   let k=tickets(o);let t=a.ticketId===undefined?k.find(t=>a.action==='advance'?['Pending','Preparing'].includes(t.status):t.status==='Ready'):k.find(t=>t.id===a.ticketId);if(!t)return 'Ticket not found';
   if(a.action==='advance'){if(!['Pending','Preparing'].includes(t.status))return 'Ticket cannot be advanced';t.status=t.status==='Pending'?'Preparing':'Ready';o.preparedBy=u.name}
   else{if(t.status!=='Ready')return 'Ticket not ready';t.status='Served';o.servedBy=u.name}
   status(o);log(o,u,'kot_'+t.status.toLowerCase(),{ticket:t.id});return null
  }
  if(a.action==='pay'){
   if(o.paid||!methods.includes(a.method))return 'Payment already recorded or invalid';
   const shift=openShift(d,u);if(u.role==='cashier'&&!shift)return 'Open a cashier shift before recording payment';
   let prior=payments(o),balance=round(o.total-received(o)),amount=a.amount===undefined?balance:a.amount;
   if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||Math.abs(round(amount)-amount)>1e-7||round(amount)>balance)return 'Enter a payment amount no greater than the balance';
   o.payments=prior;let time=new Date().toISOString();o.payments.push({amount:round(amount),method:a.method,time,by:u.name,shiftId:shift?.id||null});o.paid=received(o)===round(o.total);if(o.paid){o.method=new Set(o.payments.map(p=>p.method)).size===1?a.method:'Split';o.paidAt=time;o.paidBy=u.name}log(o,u,'payment_recorded',{amount:round(amount),method:a.method});return null
  }
  return 'Invalid action';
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
