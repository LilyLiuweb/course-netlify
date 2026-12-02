import { getStore } from '@netlify/blobs';
import { timingSafeEqual, createHash } from 'node:crypto';
import seed from '../../seed.json' with {type:'json'};
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const digest=x=>createHash('sha256').update(x).digest();
function configuredSecrets(){
 const admin=process.env.ADMIN_PASSWORD;
 const servant=process.env.SERVANT_PASSWORD;
 if(!admin||admin.length<16||!servant||servant.length<16||admin===servant)return null;
 return {admin,servant};
}
const defaultTags=[
 {id:'children',name:'主日兒童',color:'#3b82f6'},
 {id:'friends',name:'朋友日',color:'#eab308'},
 {id:'science',name:'科學營',color:'#f97316'},
 {id:'character',name:'品格園',color:'#22c55e'},
 {id:'gathering',name:'集中主日聚會',color:'#65a30d'}
];
function taiwanToday(){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const part=type=>parts.find(item=>item.type===type)?.value;
 return `${part('year')}-${part('month')}-${part('day')}`;
}
function dynamicScheduleTitle(title){
 const [year,month]=taiwanToday().split('-').map(Number);
 const startYear=month>=9?year:year-1;
 const academicYear=startYear-1911;
 if(typeof title!=='string'||!title.trim())return `${academicYear}學年度兒童主日聚會課程表`;
 return title.replace(/\d+學年度/,`${academicYear}學年度`);
}
function toIsoDate(date){
 const match=/^(\d{3})\/(\d{1,2})\/(\d{1,2})$/.exec(date);
 return match?`${Number(match[1])+1911}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`:null;
}
function normalizeServingText(text){
 return text.trim().split('\n').map(line=>line.trim().replace(/\s*\/\s*/g,' / ')).join('\n');
}
function findServingGroup(text,groups){
 const normalized=normalizeServingText(text||'');
 const index=groups.findIndex(group=>normalizeServingText(group.text)===normalized);
 return index<0?null:index+1;
}
function defaultRosterGroups(data){
 const rows=Array.isArray(data.rows)?data.rows:[];
 const collect=pattern=>{
  const row=rows.find(item=>pattern.test(item.group));
  return Array.from(new Set((row?.cells||[]).map(cell=>cell?.text?.trim()).filter(Boolean).map(normalizeServingText))).slice(0,7);
 };
 return {
  preschool:collect(/學齡前.*服事者/).map((text,index)=>({name:`第${index+1}組`,text})),
  school:collect(/學齡(?!前).*服事者/).map((text,index)=>({name:`第${index+1}組`,text}))
 };
}
function normalizeRosterGroups(value,data){
 const defaults=defaultRosterGroups(data);
 const normalize=role=>Array.from({length:7},(_,index)=>{
  const entry=value?.[role]?.[index];
  if(typeof entry==='string')return {name:`第${index+1}組`,text:entry};
  if(entry&&typeof entry==='object')return {name:entry.name??`第${index+1}組`,text:entry.text??defaults[role][index]?.text??''};
  return defaults[role][index]??{name:`第${index+1}組`,text:''};
 });
 return {preschool:normalize('preschool'),school:normalize('school')};
}
function inferredRotationForCells(cells,groups){
 return {
  preschool:findServingGroup(cells?.[0]?.text,groups.preschool),
  school:findServingGroup(cells?.[1]?.text,groups.school)
 };
}
function servingRotations(data,groups){
 return (data.columns||[]).map((_,index)=>{
  const inferred=inferredRotationForCells(rowCellsForDate(data,index),groups);
  const stored=data.servingRotations?.[index];
  const get=role=>stored&&Object.prototype.hasOwnProperty.call(stored,role)
   ?(Number.isInteger(stored[role])&&stored[role]>=1&&stored[role]<=7?stored[role]:null)
   :inferred[role];
  return {preschool:get('preschool'),school:get('school')};
 });
}
function inferredTagId(data,index){
 const rows=Array.isArray(data.rows)?data.rows:[];
 const has=patterns=>rows.some(row=>{
  const text=row.cells?.[index]?.text||'';
  return patterns.some(pattern=>text.includes(pattern));
 });
 if(has(['科學體驗營','科學營']))return 'science';
 if(has(['朋友日']))return 'friends';
 if(has(['兒童品格園','品格園']))return 'character';
 if(has(['全召會集中主日聚會']))return 'gathering';
 return 'children';
}
function rowCellsForDate(data,index){
 return (Array.isArray(data.rows)?data.rows:[]).slice(0,4).map(row=>row.cells?.[index]||{text:'',className:''});
}
function sameCells(left,right){
 return Array.isArray(left)&&Array.isArray(right)&&left.length===right.length&&left.every((cell,index)=>
  cell?.text===right[index]?.text&&cell?.className===right[index]?.className
 );
}
export default async function(req){
 try {
 const store=getStore({name:'course-schedule',consistency:'strong'});
 const entry=await store.getWithMetadata('schedule',{type:'json'});
 const data=entry?.data??seed;
 const tags=Array.isArray(data.tags)?data.tags:defaultTags;
 const rosterGroups=normalizeRosterGroups(data.rosterGroups,data);
 const rotationIndices=servingRotations(data,rosterGroups);
 if(req.method==='GET') return json({...data,title:dynamicScheduleTitle(data.title),tags,rosterGroups,servingRotations:rotationIndices,revision:entry?.etag??null});
 if(req.method==='POST'){
  const secrets=configuredSecrets();
  if(!secrets)return json({error:'請設定不同且各至少16字元的 ADMIN_PASSWORD 與 SERVANT_PASSWORD'},503);
  const password=req.headers.get('x-admin-password')||'';
  const role=timingSafeEqual(digest(password),digest(secrets.admin))?'admin'
   :timingSafeEqual(digest(password),digest(secrets.servant))?'servant':null;
  return role?json({role}):json({error:'密碼錯誤'},401);
 }
 if(req.method!=='PUT')return json({error:'不支援此操作'},405);
 const role=req.headers.get('x-user-role');
 if(role!=='admin'&&role!=='servant')return json({error:'請先登入'},401);
 const secrets=configuredSecrets();
 if(!secrets)return json({error:'請設定不同且各至少16字元的 ADMIN_PASSWORD 與 SERVANT_PASSWORD'},503);
 if(!timingSafeEqual(digest(req.headers.get('x-admin-password')||''),digest(secrets[role])))return json({error:'密碼錯誤，請重新登入'},401);
 const raw=await req.text(); if(raw.length>500000)return json({error:'資料太大'},413);
 const body=JSON.parse(raw);
 const {revision,records}=body;
 if(revision!==(entry?.etag??null))return json({error:'其他人已更新，請先備份草稿再重新載入'},409);
 if(!Array.isArray(records)||records.length>500)return json({error:'資料格式錯誤'},400);
 const nextTags=body.tags??tags;
 const nextRosterGroups=body.rosterGroups??rosterGroups;
 if(role==='servant'&&(JSON.stringify(nextTags)!==JSON.stringify(tags)||JSON.stringify(nextRosterGroups)!==JSON.stringify(rosterGroups)))return json({error:'服事者僅可新增、修改及刪除課程'},403);
 if(!Array.isArray(nextTags)||nextTags.length<1||nextTags.length>50)return json({error:'標籤資料格式錯誤'},400);
 const tagIds=new Set();
 for(const tag of nextTags){
  if(!tag||typeof tag.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,39}$/.test(tag.id)||tagIds.has(tag.id)||typeof tag.name!=='string'||!tag.name.trim()||tag.name.trim().length>40||typeof tag.color!=='string'||!/^#[0-9a-fA-F]{6}$/.test(tag.color))return json({error:'標籤資料格式錯誤'},400);
  tagIds.add(tag.id);
 }
 if(!nextRosterGroups||!Array.isArray(nextRosterGroups.preschool)||!Array.isArray(nextRosterGroups.school)||nextRosterGroups.preschool.length!==7||nextRosterGroups.school.length!==7||[...nextRosterGroups.preschool,...nextRosterGroups.school].some(group=>!group||typeof group.name!=='string'||!group.name.trim()||group.name.trim().length>40||typeof group.text!=='string'||!group.text.trim()||group.text.length>2000))return json({error:'服事輪替名單格式錯誤，學齡前與學齡各需設定七組'},400);
 const seen=new Set();
 for(const r of records){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(r.date);const rotations=r.rotationGroups;if(!m||Number(m[1])<1912||Number(m[1])>2200||!Number.isFinite(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date||seen.has(r.date)||!Array.isArray(r.cells)||r.cells.length!==4||r.cells.some(c=>typeof c.text!=='string'||c.text.length>2000||typeof c.className!=='string'||!/^[-\w ]{0,100}$/.test(c.className))||(r.tagId!==null&&r.tagId!==undefined&&!tagIds.has(r.tagId))||(rotations!==undefined&&(!rotations||['preschool','school'].some(role=>rotations[role]!==null&&(!Number.isInteger(rotations[role])||rotations[role]<1||rotations[role]>7)))))return json({error:'日期重複或欄位格式錯誤'},400);seen.add(r.date);}
 const today=taiwanToday();
 const incomingByDate=new Map(records.map(record=>[record.date,record]));
 for(let i=0;i<(data.columns||[]).length;i++){
  const existingDate=toIsoDate(data.columns[i]);
  if(!existingDate||existingDate>=today)continue;
  const incoming=incomingByDate.get(existingDate);
  const currentRotations=rotationIndices[i];
  const incomingRotations=incoming?.rotationGroups??inferredRotationForCells(incoming?.cells,rosterGroups);
  if(!incoming||!sameCells(rowCellsForDate(data,i),incoming.cells)||(incoming.tagId??inferredTagId(data,i))!==(data.eventTags?.[i]??inferredTagId(data,i))||incomingRotations.preschool!==currentRotations.preschool||incomingRotations.school!==currentRotations.school)return json({error:'過去日期的課程不可修改或刪除'},400);
 }
 if(records.some(record=>record.date<today&&!((data.columns||[]).some(date=>toIsoDate(date)===record.date))))return json({error:'不能新增過去日期的課程'},400);
 records.sort((a,b)=>a.date.localeCompare(b.date));
 const next={...data,tags:nextTags,rosterGroups:nextRosterGroups,eventTags:records.map(record=>record.tagId??null),servingRotations:records.map(record=>record.rotationGroups??inferredRotationForCells(record.cells,nextRosterGroups)),columns:records.map(r=>`${Number(r.date.slice(0,4))-1911}/${r.date.slice(5).replace('-','/')}`),rows:data.rows.map((r,i)=>({...r,cells:records.map(a=>a.cells[i])})),lastUpdated:new Date().toISOString()};
 delete next.revision;
 const result=await store.setJSON('schedule',next,entry?{onlyIfMatch:entry.etag}:{onlyIfNew:true});
 if(!result.modified)return json({error:'其他人已更新，請重新載入'},409);
 return json({revision:result.etag,lastUpdated:next.lastUpdated});
 } catch(e){console.error(e);return json({error:'儲存服務發生錯誤，請稍後重試'},500);}
}
