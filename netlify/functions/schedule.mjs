import { getStore } from '@netlify/blobs';
import { timingSafeEqual, createHash } from 'node:crypto';
import seed from '../../seed.json' with {type:'json'};
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const digest=x=>createHash('sha256').update(x).digest();
export default async function(req){
 try {
 const store=getStore({name:'course-schedule',consistency:'strong'});
 const entry=await store.getWithMetadata('schedule',{type:'json'});
 const data=entry?.data??seed;
 if(req.method==='GET') return json({...data,revision:entry?.etag??null});
 if(req.method!=='PUT')return json({error:'不支援此操作'},405);
 const secret=process.env.ADMIN_PASSWORD;
 if(!secret||secret.length<16)return json({error:'請先設定至少16字元的 ADMIN_PASSWORD'},503);
 if(!timingSafeEqual(digest(req.headers.get('x-admin-password')||''),digest(secret)))return json({error:'管理密碼錯誤'},401);
 const raw=await req.text(); if(raw.length>500000)return json({error:'資料太大'},413);
 const {revision,records}=JSON.parse(raw);
 if(revision!==(entry?.etag??null))return json({error:'其他人已更新，請先備份草稿再重新載入'},409);
 if(!Array.isArray(records)||records.length>500)return json({error:'資料格式錯誤'},400);
 const seen=new Set();
 for(const r of records){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(r.date);if(!m||Number(m[1])<1912||Number(m[1])>2200||!Number.isFinite(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date||seen.has(r.date)||!Array.isArray(r.cells)||r.cells.length!==4||r.cells.some(c=>typeof c.text!=='string'||c.text.length>2000||typeof c.className!=='string'||!/^[-\w ]{0,100}$/.test(c.className)))return json({error:'日期重複或欄位格式錯誤'},400);seen.add(r.date);}
 records.sort((a,b)=>a.date.localeCompare(b.date));
 const next={...data,columns:records.map(r=>`${Number(r.date.slice(0,4))-1911}/${r.date.slice(5).replace('-','/')}`),rows:data.rows.map((r,i)=>({...r,cells:records.map(a=>a.cells[i])})),lastUpdated:new Date().toISOString()};
 delete next.revision;
 const result=await store.setJSON('schedule',next,entry?{onlyIfMatch:entry.etag}:{onlyIfNew:true});
 if(!result.modified)return json({error:'其他人已更新，請重新載入'},409);
 return json({revision:result.etag,lastUpdated:next.lastUpdated});
 } catch(e){console.error(e);return json({error:'儲存服務發生錯誤，請稍後重試'},500);}
}
