/* =====================================================================
   DEMO MODE — backend jaisa hi in-memory fake API (sirf preview ke liye)
   ===================================================================== */
let D=null;
function seedDemo(){
  const uid=()=>Math.random().toString(36).slice(2,10);
  const clients=[
    {id:"c1",name:"Sanidhya Sky",builder_name:"Sanidhya Group",active:true,fb_page_id:"1029384756",fb_page_token:"EAAGxx…a91f",meta_dataset_id:"88112233",meta_capi_token:"EAAGxx…77cc",wa_phone_number_id:"10456789",wa_token:"EAAGxx…12aa",wa_template_welcome:"lead_welcome",wa_template_lang:"en"},
    {id:"c2",name:"Vikram Luxuria Surya 2",builder_name:"Vikram Developer",active:true,fb_page_id:"5566778899",fb_page_token:"EAAGxx…bb21",meta_dataset_id:"99001122",meta_capi_token:"EAAGxx…99dd",wa_phone_number_id:"10456790",wa_token:"EAAGxx…34bb",wa_template_welcome:"lead_welcome",wa_template_lang:"en"},
    {id:"c3",name:"Aradhya Ashray",builder_name:"Aradhya Group",active:true,fb_page_id:"4433221100",fb_page_token:"EAAGxx…cc32",meta_dataset_id:"",meta_capi_token:"",wa_phone_number_id:"10456791",wa_token:"EAAGxx…56cc",wa_template_welcome:"lead_welcome",wa_template_lang:"hi"},
  ];
  const projects=[
    {id:"p1",client_id:"c1",name:"Sanidhya Sky",location:"Ramol, Ahmedabad",config:"2 & 3 BHK",price_range:"₹38 L – ₹62 L",amenities:"Clubhouse, Gym, Kids play area",brochure_url:"https://example.com/sanidhya.pdf",map_link:"https://maps.google.com",fb_form_ids:"771100223",visit_slots:"11:00 AM,01:00 PM,04:00 PM,06:00 PM"},
    {id:"p2",client_id:"c2",name:"Vikram Luxuria Surya 2",location:"New Sola Road, Naranpura",config:"3 & 4 BHK",price_range:"₹1.1 Cr – ₹1.8 Cr",amenities:"Sky lounge, Pool",brochure_url:"https://example.com/vikram.pdf",fb_form_ids:"771100224",visit_slots:"11:00 AM,04:00 PM"},
    {id:"p3",client_id:"c3",name:"Aradhya Ashray",location:"Amodar, Waghodia Road, Vadodara",config:"2 BHK",price_range:"₹24 L – ₹32 L",brochure_url:"",fb_form_ids:"771100225",visit_slots:"11:00 AM,05:00 PM"},
  ];
  const team=[{id:"t0",name:"Deep Sir",role:"admin",pin:"1234",client_ids:[],active:true},
    {id:"t1",name:"Kinjal",role:"telecaller",pin:"1111",client_ids:[],active:true,phone:"98xxxxxx01"},
    {id:"t2",name:"Riya",role:"telecaller",pin:"2222",client_ids:["c1","c3"],active:true,phone:"98xxxxxx02"},
    {id:"t3",name:"Harsh",role:"telecaller",pin:"3333",client_ids:["c2"],active:true,phone:"98xxxxxx03"}];
  const first=["Rahul","Priya","Amit","Neha","Kiran","Jignesh","Hetal","Mehul","Pooja","Ravi","Sneha","Vishal","Bhavin","Komal","Nirav","Dhruv","Ankita","Parth","Krupa","Yash"];
  const last=["Patel","Shah","Mehta","Desai","Joshi","Trivedi","Parmar","Chauhan","Solanki","Bhatt"];
  const camp={c1:["Sanidhya | Leads | Ramol 25-45","Sanidhya | Reels Retarget"],c2:["Vikram | HNI | Sola-Naranpura","Vikram | 3BHK Luxury"],c3:["Aradhya | Vadodara | Affordable 2BHK"]};
  const dist=["new","new","wa_sent","wa_sent","wa_engaged","wa_engaged","contacted","contacted","interested","visit_scheduled","visit_scheduled","visit_done","booked","not_interested","junk","junk","junk"];
  const leads=[],acts=[],msgs=[],visits=[],capi=[];
  for(let i=0;i<72;i++){
    const c=clients[i%3], p=projects.find(x=>x.client_id===c.id), st=dist[Math.floor(Math.random()*dist.length)];
    const created=new Date(Date.now()-Math.random()*14*864e5 - (i<6?0:3600e3));
    if(i<6) created.setTime(Date.now()-Math.random()*6*3600e3);
    const tcs=team.filter(t=>t.role==="telecaller"&&(!t.client_ids.length||t.client_ids.includes(c.id)));
    const id="l"+i, name=first[i%20]+" "+last[(i*7)%10], phone="9198"+String(10000000+Math.floor(Math.random()*89999999));
    const l={id,client_id:c.id,project_id:p.id,meta_lead_id:String(1200000000000000+i),source:"meta",name,phone,email:name.split(" ")[0].toLowerCase()+"@gmail.com",city:["Ahmedabad","Gandhinagar","Vadodara","Surat"][i%4],budget:["30-40 L","40-60 L","60-80 L","1 Cr+"][i%4],
      campaign_name:camp[c.id][i%camp[c.id].length],ad_name:["Reel 1 - Sample flat","Carousel - Amenities","Video - Walkthrough"][i%3],status:st,
      junk_reason:st==="junk"?JUNK_REASONS[i%JUNK_REASONS.length]:null,assigned_to:tcs[i%tcs.length].id,created_at:created.toISOString(),
      next_followup:["contacted","interested","wa_engaged"].includes(st)&&i%2?new Date(Date.now()+(Math.random()-.6)*2*864e5).toISOString():null,
      extra:{"when_are_you_planning_to_buy":["Immediately","3 months","6 months+"][i%3],"preferred_configuration":p.config},platform:i%2?"ig":"fb"};
    leads.push(l);
    acts.push({id:uid(),lead_id:id,by_name:"System",type:"status",text:`Nayi lead aayi (${l.platform==='ig'?'Instagram':'Facebook'}) — ${p.name} · assigned: ${tName2(team,l.assigned_to)}`,created_at:created.toISOString()});
    capi.push({id:uid(),lead_id:id,event_name:"Lead",ok:true,created_at:created.toISOString()});
    if(st!=="new"){
      msgs.push({id:uid(),lead_id:id,direction:"out",body:`Hello ${name.split(" ")[0]} 👋 ${p.name} me interest dikhane ke liye thank you! Brochure attached hai 📄\n[Project Details] [Schedule Visit] [Call Me]`,status:"read",created_at:new Date(created.getTime()+20e3).toISOString()});
    }
    if(["wa_engaged","visit_scheduled","visit_done","booked","interested"].includes(st)){
      msgs.push({id:uid(),lead_id:id,direction:"in",body:"Project Details",created_at:new Date(created.getTime()+40*60e3).toISOString()});
      msgs.push({id:uid(),lead_id:id,direction:"out",body:`🏢 *${p.name}*\n📍 ${p.location}\n🏠 ${p.config}\n💰 ${p.price_range}`,status:"read",created_at:new Date(created.getTime()+41*60e3).toISOString()});
    }
    if(["visit_scheduled","visit_done","booked"].includes(st)){
      const vd=new Date(created.getTime()+ (st==="visit_scheduled"? (Math.random()*6+1)*864e5 : 2*864e5));
      if(st==="visit_scheduled"&&vd<new Date()) vd.setTime(Date.now()+Math.random()*5*864e5); if(st!=="visit_scheduled"&&vd>new Date()) vd.setTime(Date.now()-(1+Math.random()*3)*864e5);
      const vt=p.visit_slots.split(",")[i%2];
      msgs.push({id:uid(),lead_id:id,direction:"in",body:"📅 Site Visit Book",created_at:new Date(created.getTime()+42*60e3).toISOString()});
      msgs.push({id:uid(),lead_id:id,direction:"out",body:`✅ Site Visit Confirmed!\n🏢 ${p.name}\n📅 ${vd.toISOString().slice(0,10)} ⏰ ${vt}`,status:"delivered",created_at:new Date(created.getTime()+43*60e3).toISOString()});
      visits.push({id:"v"+i,lead_id:id,client_id:c.id,project_id:p.id,visit_date:vd.toISOString().slice(0,10),visit_time:vt,status:st==="visit_scheduled"?"scheduled":"done",booked_via:i%3?"whatsapp":"telecaller"});
      acts.push({id:uid(),lead_id:id,by_name:"WhatsApp Bot",type:"visit",text:`Site visit book: ${vd.toISOString().slice(0,10)} ${vt}`,created_at:new Date(created.getTime()+43*60e3).toISOString()});
    }
    if(CAPI_MAP[st]&&st!=="new") capi.push({id:uid(),lead_id:id,event_name:CAPI_MAP[st],ok:c.id!=="c3",response:c.id==="c3"?"missing dataset/token/meta_lead_id":"",created_at:new Date().toISOString()});
  }
  return {clients,projects,team,leads,acts,msgs,visits,capi,uid};
}
function tName2(team,id){return team.find(t=>t.id===id)?.name??"—"}
async function demoApi(a,b){
  if(!D) D=seedDemo();
  const me=state.me, now=new Date().toISOString(), uid=D.uid;
  const log=(lead_id,text,type="status",by=me?.name)=>D.acts.unshift({id:uid(),lead_id,by_name:by,type,text,created_at:new Date().toISOString()});
  const capiEv=(l,s)=>{ if(!CAPI_MAP[s]) return; const c=D.clients.find(x=>x.id===l.client_id); const ok=!!(c.meta_dataset_id&&c.meta_capi_token); D.capi.unshift({id:uid(),lead_id:l.id,event_name:CAPI_MAP[s],ok,response:ok?"":"missing dataset/token",created_at:new Date().toISOString()}); if(ok) log(l.id,"Meta ko event bheja: "+CAPI_MAP[s],"capi","System"); };
  const chg=(l,s,extra={})=>{ log(l.id,`Status: ${l.status} → ${s}${extra.junk_reason?" ("+extra.junk_reason+")":""}`); Object.assign(l,{status:s},extra); capiEv(l,s); };
  const visible=l=>me.role==="admin"||((!me.cids?.length||me.cids.includes(l.client_id))&&(!l.assigned_to||l.assigned_to===me.id));
  const strip=t=>({...t,pin:undefined});
  switch(a){
    case "login":{const u=D.team.find(t=>t.pin===String(b.pin)&&t.active); if(!u) throw new Error("incorrect PIN (demo: admin 1234, telecaller 1111)"); state.me={id:u.id,name:u.name,role:u.role,cids:u.client_ids}; return {token:"demo",user:state.me};}
    case "bootstrap": return {me, clients:D.clients.filter(c=>me.role==="admin"||!me.cids?.length||me.cids.includes(c.id)), projects:D.projects, team:D.team.map(strip)};
    case "leads": return {leads:D.leads.filter(l=>(!b.client_id||l.client_id===b.client_id)&&visible(l)).sort((x,y)=>new Date(y.created_at)-new Date(x.created_at))};
    case "lead_detail":{const l=D.leads.find(x=>x.id===b.id); return {lead:l,activities:D.acts.filter(x=>x.lead_id===b.id).sort((x,y)=>new Date(y.created_at)-new Date(x.created_at)),messages:D.msgs.filter(x=>x.lead_id===b.id).sort((x,y)=>new Date(x.created_at)-new Date(y.created_at)),visits:D.visits.filter(v=>v.lead_id===b.id),capi:D.capi.filter(x=>x.lead_id===b.id).sort((x,y)=>new Date(y.created_at)-new Date(x.created_at))};}
    case "update_lead":{const l=D.leads.find(x=>x.id===b.id); for(const k of ["project_id","assigned_to","notes","next_followup"]) if(k in b) l[k]=b[k]||null;
      if(b.status&&b.status!==l.status) chg(l,b.status,b.status==="junk"?{junk_reason:b.junk_reason}:{}); return {ok:true};}
    case "bulk_status":{let n=0; for(const id of b.ids){const l=D.leads.find(x=>x.id===id); if(l&&l.status!==b.status){chg(l,b.status,b.status==="junk"?{junk_reason:b.junk_reason}:{});n++}} return {ok:true,updated:n};}
    case "log_call":{const l=D.leads.find(x=>x.id===b.id); log(l.id,`📞 ${b.outcome}${b.note?" — "+b.note:""}`,"call"); if(["new","wa_sent","wa_engaged"].includes(l.status)&&!/reach|Busy|Switched/.test(b.outcome)) chg(l,"contacted"); l.next_followup=b.next_followup||null; return {ok:true};}
    case "add_note": log(b.id,b.text,"note"); return {ok:true};
    case "add_lead":{const l={id:uid(),client_id:b.client_id,project_id:b.project_id,source:b.source,name:b.name,phone:(b.phone||"").replace(/\D/g,"").replace(/^(\d{10})$/,"91$1"),city:b.city,status:"new",assigned_to:me.role==="admin"?null:me.id,created_at:now,extra:{}}; D.leads.unshift(l); log(l.id,"Manual lead add ki"); return {lead:l};}
    case "send_wa":{const l=D.leads.find(x=>x.id===b.id), p=D.projects.find(x=>x.id===l.project_id);
      const lastIn=D.msgs.filter(m=>m.lead_id===l.id&&m.direction==="in").pop();
      if(b.kind==="text"&&(!lastIn||Date.now()-new Date(lastIn.created_at)>864e5)) return {ok:false,error:"24 ghante ki window band hai — pehle template bhejo"};
      if(b.kind==="brochure"&&!p?.brochure_url) return {ok:false,error:"Project me brochure URL nahi hai"};
      const body=b.kind==="brochure"?`📄 ${p.name} Brochure.pdf`:b.kind==="template"?`[Template resend] lead_welcome`:b.text;
      D.msgs.push({id:uid(),lead_id:l.id,direction:"out",body,status:"sent",created_at:now}); log(l.id,`WhatsApp bheja (${b.kind})`,"wa"); return {ok:true};}
    case "visits": return {visits:D.visits.filter(v=>(!b.client_id||v.client_id===b.client_id)&&v.visit_date>=b.from&&v.visit_date<=b.to&&(me.role==="admin"||!me.cids?.length||me.cids.includes(v.client_id))).map(v=>({...v,lc_leads:D.leads.find(l=>l.id===v.lead_id)}))};
    case "add_visit":{const l=D.leads.find(x=>x.id===b.lead_id); D.visits.filter(v=>v.lead_id===l.id&&v.status==="scheduled").forEach(v=>v.status="rescheduled");
      D.visits.push({id:uid(),lead_id:l.id,client_id:l.client_id,project_id:l.project_id,visit_date:b.visit_date,visit_time:b.visit_time,status:"scheduled",booked_via:"telecaller"});
      log(l.id,`Site visit fix: ${b.visit_date} ${b.visit_time}`,"visit"); if(l.status!=="visit_scheduled") chg(l,"visit_scheduled");
      if(b.notify) D.msgs.push({id:uid(),lead_id:l.id,direction:"out",body:`✅ Site visit confirmed\n📅 ${b.visit_date} ⏰ ${b.visit_time}`,status:"sent",created_at:now}); return {ok:true};}
    case "update_visit":{const v=D.visits.find(x=>x.id===b.id); v.status=b.status; const l=D.leads.find(x=>x.id===v.lead_id); log(l.id,`Visit ${v.visit_date}: ${b.status}`,"visit"); if(b.status==="done"&&!["visit_done","booked"].includes(l.status)) chg(l,"visit_done"); return {ok:true};}
    case "save_client":{const c=b.client; if(c.id){const o=D.clients.find(x=>x.id===c.id); for(const k in c) if(c[k]!==null||!/token/.test(k)) o[k]=c[k];} else D.clients.push({...c,id:uid()}); return {ok:true};}
    case "save_project":{const p=b.project; if(p.id) Object.assign(D.projects.find(x=>x.id===p.id),p); else D.projects.push({...p,id:uid()}); return {ok:true};}
    case "save_team":{const t=b.member; if(t.id){const o=D.team.find(x=>x.id===t.id); Object.assign(o,{...t,pin:t.pin||o.pin});} else D.team.push({...t,id:uid()}); return {ok:true};}
    case "delete":{const k={client:"clients",project:"projects",team:"team",lead:"leads"}[b.what]; D[k]=D[k].filter(x=>x.id!==b.id); return {ok:true};}
    case "sync_meta": return {ok:true,forms:1,queued:0};
  }
  throw new Error("demo: unknown "+a);
}
