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
function configuredTestPassword(){
 const test=process.env.TEST_PASSWORD;
 if(!test||test.length<16||test===process.env.ADMIN_PASSWORD||test===process.env.SERVANT_PASSWORD)return null;
 return test;
}
function roleForPassword(password,secrets){
 const role=secrets?['admin','servant'].find(name=>timingSafeEqual(digest(password),digest(secrets[name]))):null;
 const testPassword=configuredTestPassword();
 return role??(testPassword&&timingSafeEqual(digest(password),digest(testPassword))?'test':null);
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
function courseLinksForData(data){
 if(Array.isArray(data.courseLinks))return data.courseLinks;
 const links=[];
 for(const note of Array.isArray(data.notes)?data.notes:[]){
  const age=note.includes('幼兒：')?'preschool':note.includes('學齡：')?'school':null;
  if(!age)continue;
  const pattern=/<a\b[^>]*href=(["'])(.*?)\1[^>]*>(.*?)<\/a>/gi;
  for(const match of note.matchAll(pattern)){
   const title=match[3].replace(/<[^>]*>/g,'').trim();
   if(title)links.push({age,title,url:match[2]});
  }
 }
 return links;
}
function validCourseUrl(value){
 try{return ['http:','https:'].includes(new URL(value).protocol);}catch{return false;}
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
function normalizeServiceAreas(value,data){
 const defaults=['親職一','市府區','泰山二區','親職二區','青少年區','泰山一區'];
 const names=new Set(Array.isArray(value)?[]:defaults);
 if(Array.isArray(value)){
 for(const area of value){
  if(area&&typeof area.name==='string'&&area.name.trim())names.add(area.name.trim());
 }
 }
 for(const group of [...(normalizeRosterGroups(data.rosterGroups,data).preschool||[]),...(normalizeRosterGroups(data.rosterGroups,data).school||[])]){
 for(const line of String(group.text||'').split(/\r?\n/)){
  const divider=line.lastIndexOf('/');
  if(divider>=0){const name=line.slice(0,divider).trim();if(name)names.add(name);}
 }
 }
 return Array.from(names).sort((left,right)=>left.localeCompare(right,'zh-TW',{sensitivity:'base'})).map((name,index)=>({id:`area-${index+1}`,name}));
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
 const isPreviewSite=process.env.SCHEDULE_ENV==='testing';
 if(req.method==='POST'){
  const secrets=configuredSecrets();
  if(!secrets&&!isPreviewSite)return json({error:'請設定不同且各至少16字元的 ADMIN_PASSWORD 與 SERVANT_PASSWORD'},503);
  if(isPreviewSite&&!configuredTestPassword())return json({error:'測試站請設定至少16字元的 TEST_PASSWORD'},503);
  const role=roleForPassword(req.headers.get('x-admin-password')||'',secrets);
  if(isPreviewSite&&role&&role!=='test')return json({error:'測試站僅開放測試權限登入'},403);
  return role?json({role}):json({error:'密碼錯誤'},401);
 }
 if(req.method!=='GET'&&req.method!=='PUT')return json({error:'不支援此操作'},405);
 const secrets=configuredSecrets();
 let role=null;
 if(req.method==='GET'){
  role=roleForPassword(req.headers.get('x-admin-password')||'',secrets);
 }else{
  const requestedRole=req.headers.get('x-user-role');
  if(!['admin','servant','test'].includes(requestedRole))return json({error:'請先登入'},401);
  if(!secrets&&!isPreviewSite)return json({error:'請設定不同且各至少16字元的 ADMIN_PASSWORD 與 SERVANT_PASSWORD'},503);
  if(isPreviewSite&&!configuredTestPassword())return json({error:'測試站請設定至少16字元的 TEST_PASSWORD'},503);
  role=roleForPassword(req.headers.get('x-admin-password')||'',secrets);
  if(role!==requestedRole)return json({error:'密碼錯誤，請重新登入'},401);
  if(isPreviewSite&&role!=='test')return json({error:'測試站僅允許測試權限儲存資料'},403);
 }
 const isTestRole=role==='test';
 const usesTestStore=isTestRole||isPreviewSite;
 const testStore=usesTestStore?getStore({name:'course-schedule-test',consistency:'strong'}):null;
 const publicStore=usesTestStore?null:getStore({name:'course-schedule',consistency:'strong'});
 const draftStore=usesTestStore?testStore:getStore({name:'course-schedule-draft',consistency:'strong'});
 const publicEntry=usesTestStore?null:await publicStore.getWithMetadata('schedule',{type:'json'});
 const draftEntry=await draftStore.getWithMetadata('schedule',{type:'json'});
 const publicData=publicEntry?.data??seed;
 const data=usesTestStore?(draftEntry?.data??seed):publicData;
 const tags=Array.isArray(data.tags)?data.tags:defaultTags;
 const rosterGroups=normalizeRosterGroups(data.rosterGroups,data);
 const serviceAreas=normalizeServiceAreas(data.serviceAreas,data);
 const rotationIndices=servingRotations(data,rosterGroups);
 if(req.method==='GET'){
  if(usesTestStore){
   return json({...data,title:dynamicScheduleTitle(data.title),tags,rosterGroups,serviceAreas,courseLinks:courseLinksForData(data),materials:Array.isArray(data.materials)?data.materials:[],preschoolLessonAssignments:Array.isArray(data.preschoolLessonAssignments)?data.preschoolLessonAssignments:(data.columns||[]).map(()=>null),schoolLessonAssignments:Array.isArray(data.schoolLessonAssignments)?data.schoolLessonAssignments:(data.columns||[]).map(()=>null),lessonAssignments:Array.isArray(data.lessonAssignments)?data.lessonAssignments:(data.columns||[]).map(()=>null),servingRotations:rotationIndices,revision:draftEntry?.etag??null,draftRevision:draftEntry?.etag??null,publishedRevision:null});
  }
  if(role&&draftEntry){
   const draft=draftEntry.data;
   const draftTags=Array.isArray(draft.tags)?draft.tags:tags;
   const draftRoster=normalizeRosterGroups(draft.rosterGroups,draft);
   const draftAreas=normalizeServiceAreas(draft.serviceAreas,draft);
   const draftRotations=servingRotations(draft,draftRoster);
   return json({...draft,title:dynamicScheduleTitle(draft.title),tags:draftTags,rosterGroups:draftRoster,serviceAreas:draftAreas,courseLinks:courseLinksForData(draft),materials:Array.isArray(draft.materials)?draft.materials:[],preschoolLessonAssignments:Array.isArray(draft.preschoolLessonAssignments)?draft.preschoolLessonAssignments:(draft.columns||[]).map(()=>null),schoolLessonAssignments:Array.isArray(draft.schoolLessonAssignments)?draft.schoolLessonAssignments:(draft.columns||[]).map(()=>null),lessonAssignments:Array.isArray(draft.lessonAssignments)?draft.lessonAssignments:(draft.columns||[]).map(()=>null),servingRotations:draftRotations,revision:draftEntry.etag,draftRevision:draftEntry.etag,publishedRevision:publicEntry?.etag??null});
  }
  return json({...data,title:dynamicScheduleTitle(data.title),tags,rosterGroups,serviceAreas,courseLinks:courseLinksForData(data),materials:Array.isArray(data.materials)?data.materials:[],preschoolLessonAssignments:Array.isArray(data.preschoolLessonAssignments)?data.preschoolLessonAssignments:(data.columns||[]).map(()=>null),schoolLessonAssignments:Array.isArray(data.schoolLessonAssignments)?data.schoolLessonAssignments:(data.columns||[]).map(()=>null),lessonAssignments:Array.isArray(data.lessonAssignments)?data.lessonAssignments:(data.columns||[]).map(()=>null),servingRotations:rotationIndices,revision:draftEntry?.etag??null,draftRevision:draftEntry?.etag??null,publishedRevision:publicEntry?.etag??null});
 }
 const raw=await req.text(); if(raw.length>500000)return json({error:'資料太大'},413);
 const body=JSON.parse(raw);
 const action=isTestRole?'test':body.action==='draft'?'draft':'publish';
 if(isTestRole&&body.action!=='test')return json({error:'測試權限僅可儲存至測試區，不能儲存草稿或發布正式區'},403);
 if(!isTestRole&&body.action==='test')return json({error:'測試資料只能由測試權限儲存'},403);
 const {records}=body;
 if(action==='test'){
  if(body.revision!==(draftEntry?.etag??null))return json({error:'測試資料已被其他人更新，請重新載入'},409);
 }else if(action==='draft'){
  if(body.revision!==(draftEntry?.etag??null))return json({error:'草稿已被其他人更新，請重新載入草稿'},409);
 }else{
  if(body.revision!==(draftEntry?.etag??null))return json({error:'草稿已變更，請先儲存草稿再發布'},409);
  if(body.publishedRevision!==(publicEntry?.etag??null))return json({error:'正式區已被其他人更新，請重新載入後再發布'},409);
 }
 if(!Array.isArray(records)||records.length>500)return json({error:'資料格式錯誤'},400);
 const nextTags=body.tags??tags;
 const nextRosterGroups=body.rosterGroups??rosterGroups;
 const nextServiceAreas=Array.isArray(body.serviceAreas)?body.serviceAreas:serviceAreas;
 const nextCourseLinks=body.courseLinks??courseLinksForData(data);
 const nextMaterials=(body.materials??(Array.isArray(data.materials)?data.materials:[])).map(material=>material&&typeof material==='object'?{...material,age:['preschool','school'].includes(material.age)?material.age:'preschool'}:material);
 const normalizedExistingMaterials=(Array.isArray(data.materials)?data.materials:[]).map(material=>material&&typeof material==='object'?{...material,age:['preschool','school'].includes(material.age)?material.age:'preschool'}:material);
 if(role==='servant'&&(JSON.stringify(nextTags)!==JSON.stringify(tags)||JSON.stringify(nextRosterGroups)!==JSON.stringify(rosterGroups)||JSON.stringify(nextServiceAreas)!==JSON.stringify(serviceAreas)||JSON.stringify(nextCourseLinks)!==JSON.stringify(courseLinksForData(data))||JSON.stringify(nextMaterials)!==JSON.stringify(normalizedExistingMaterials)))return json({error:'服事者僅可新增、修改及刪除課程'},403);
 if(!Array.isArray(nextTags)||nextTags.length<1||nextTags.length>50)return json({error:'標籤資料格式錯誤'},400);
 const tagIds=new Set();
 for(const tag of nextTags){
  if(!tag||typeof tag.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,39}$/.test(tag.id)||tagIds.has(tag.id)||typeof tag.name!=='string'||!tag.name.trim()||tag.name.trim().length>40||typeof tag.color!=='string'||!/^#[0-9a-fA-F]{6}$/.test(tag.color))return json({error:'標籤資料格式錯誤'},400);
  tagIds.add(tag.id);
 }
 if(!Array.isArray(nextCourseLinks)||nextCourseLinks.length>100||nextCourseLinks.some(link=>!link||!['preschool','school'].includes(link.age)||typeof link.title!=='string'||!link.title.trim()||link.title.trim().length>80||typeof link.url!=='string'||link.url.length>2000||!/^https?:\/\//i.test(link.url)||!validCourseUrl(link.url)))return json({error:'課程連結格式錯誤'},400);
 if(!Array.isArray(nextMaterials)||nextMaterials.length>500)return json({error:'教材資料格式錯誤'},400);
 const materialIds=new Set();
 for(const material of nextMaterials){
  if(!material||typeof material.id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(material.id)||materialIds.has(material.id)||!['preschool','school'].includes(material.age)||['story','song','scripture'].some(field=>typeof material[field]!=='string'||material[field].length>200)||!['story','song','scripture'].some(field=>material[field].trim()))return json({error:'教材資料格式錯誤'},400);
  materialIds.add(material.id);
 }
 if(!nextRosterGroups||!Array.isArray(nextRosterGroups.preschool)||!Array.isArray(nextRosterGroups.school)||nextRosterGroups.preschool.length!==7||nextRosterGroups.school.length!==7||[...nextRosterGroups.preschool,...nextRosterGroups.school].some(group=>!group||typeof group.name!=='string'||!group.name.trim()||group.name.trim().length>40||typeof group.text!=='string'||!group.text.trim()||group.text.length>2000))return json({error:'服事輪替名單格式錯誤，學齡前與學齡各需設定七組'},400);
 if(!Array.isArray(nextServiceAreas)||nextServiceAreas.length>100||nextServiceAreas.some(area=>!area||typeof area.id!=='string'||typeof area.name!=='string'||!area.name.trim()||area.name.trim().length>40))return json({error:'分區資料格式錯誤'},400);
 const seen=new Set();
 for(const r of records){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(r.date);const rotations=r.rotationGroups;const preschoolId=r.preschoolMaterialId??r.materialId??null;const schoolId=r.schoolMaterialId??null;const preschoolMaterial=nextMaterials.find(material=>material.id===preschoolId);const schoolMaterial=nextMaterials.find(material=>material.id===schoolId);if(!m||Number(m[1])<1912||Number(m[1])>2200||!Number.isFinite(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date||seen.has(r.date)||!Array.isArray(r.cells)||r.cells.length!==4||r.cells.some(c=>typeof c.text!=='string'||c.text.length>2000||typeof c.className!=='string'||!/^[-\w ]{0,100}$/.test(c.className))||(r.tagId!==null&&r.tagId!==undefined&&!tagIds.has(r.tagId))||(preschoolId!==null&&(!preschoolMaterial||preschoolMaterial.age!=='preschool'))||(schoolId!==null&&(!schoolMaterial||schoolMaterial.age!=='school'))||(rotations!==undefined&&(!rotations||['preschool','school'].some(role=>rotations[role]!==null&&(!Number.isInteger(rotations[role])||rotations[role]<1||rotations[role]>7)))))return json({error:'日期重複或欄位格式錯誤'},400);seen.add(r.date);}
 const today=taiwanToday();
 const incomingByDate=new Map(records.map(record=>[record.date,record]));
 for(let i=0;i<(data.columns||[]).length;i++){
  const existingDate=toIsoDate(data.columns[i]);
  if(!existingDate||existingDate>=today)continue;
  const incoming=incomingByDate.get(existingDate);
  const currentRotations=rotationIndices[i];
  const incomingRotations=incoming?.rotationGroups??inferredRotationForCells(incoming?.cells,rosterGroups);
  const incomingPreschool=incoming?.preschoolMaterialId??incoming?.materialId??null;
  const incomingSchool=incoming?.schoolMaterialId??null;
  const legacyId=data.lessonAssignments?.[i]??null;
  const legacyMaterial=(data.materials||[]).find(material=>material.id===legacyId);
  const legacyPreschool=legacyMaterial?.age==='preschool'?legacyId:null;
  const legacySchool=legacyMaterial?.age==='school'?legacyId:null;
  const currentPreschool=data.preschoolLessonAssignments?.[i]??legacyPreschool;
  const currentSchool=data.schoolLessonAssignments?.[i]??legacySchool;
  if(!incoming||!sameCells(rowCellsForDate(data,i),incoming.cells)||(incoming.tagId??inferredTagId(data,i))!==(data.eventTags?.[i]??inferredTagId(data,i))||incomingRotations.preschool!==currentRotations.preschool||incomingRotations.school!==currentRotations.school||incomingPreschool!==currentPreschool||incomingSchool!==currentSchool)return json({error:'過去日期的課程不可修改或刪除'},400);
 }
 if(records.some(record=>record.date<today&&!((data.columns||[]).some(date=>toIsoDate(date)===record.date))))return json({error:'不能新增過去日期的課程'},400);
 records.sort((a,b)=>a.date.localeCompare(b.date));
 const sortedServiceAreas=normalizeServiceAreas(nextServiceAreas,data).map(area=>({id:area.id,name:area.name}));
 const next={...data,tags:nextTags,rosterGroups:nextRosterGroups,serviceAreas:sortedServiceAreas,courseLinks:nextCourseLinks,materials:nextMaterials,preschoolLessonAssignments:records.map(record=>record.preschoolMaterialId??record.materialId??null),schoolLessonAssignments:records.map(record=>record.schoolMaterialId??null),lessonAssignments:records.map(record=>record.preschoolMaterialId??record.schoolMaterialId??record.materialId??null),eventTags:records.map(record=>record.tagId??null),servingRotations:records.map(record=>record.rotationGroups??inferredRotationForCells(record.cells,nextRosterGroups)),columns:records.map(r=>`${Number(r.date.slice(0,4))-1911}/${r.date.slice(5).replace('-','/')}`),rows:data.rows.map((r,i)=>({...r,cells:records.map(a=>a.cells[i])})),lastUpdated:new Date().toISOString()};
 delete next.revision;
 if(action==='test'){
  const result=await testStore.setJSON('schedule',next,draftEntry?{onlyIfMatch:draftEntry.etag}:{onlyIfNew:true});
  if(!result.modified)return json({error:'測試資料已被其他人更新，請重新載入'},409);
  return json({revision:result.etag,draftRevision:result.etag,publishedRevision:null,lastUpdated:next.lastUpdated});
 }
 if(action==='draft'){
  const result=await draftStore.setJSON('schedule',next,draftEntry?{onlyIfMatch:draftEntry.etag}:{onlyIfNew:true});
  if(!result.modified)return json({error:'草稿已被其他人更新，請重新載入'},409);
  return json({revision:result.etag,draftRevision:result.etag,publishedRevision:publicEntry?.etag??null,lastUpdated:next.lastUpdated});
 }
 const publicResult=await publicStore.setJSON('schedule',next,publicEntry?{onlyIfMatch:publicEntry.etag}:{onlyIfNew:true});
 if(!publicResult.modified)return json({error:'正式區已被其他人更新，請重新載入後再發布'},409);
 const draftResult=await draftStore.setJSON('schedule',next,draftEntry?{onlyIfMatch:draftEntry.etag}:{onlyIfNew:true});
 if(!draftResult.modified)return json({error:'草稿同步失敗，正式區已更新請重新載入草稿'},409);
 return json({revision:draftResult.etag,draftRevision:draftResult.etag,publishedRevision:publicResult.etag,lastUpdated:next.lastUpdated});
 } catch(e){console.error(e);return json({error:'儲存服務發生錯誤，請稍後重試'},500);}
}
