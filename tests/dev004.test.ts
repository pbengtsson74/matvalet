import { readdir,readFile } from 'node:fs/promises'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { makeDb,newUser,query,read,rpc,type Db } from './db'
import { dateAt,groups } from '../supabase/functions/_shared/domain'
import { mealEstimate } from '../supabase/functions/_shared/pricing'
import { calendarWeek,nextPlanningWeek } from '../supabase/functions/_shared/schedule'
import { listsokList,storeList } from '../src/store-export'
import type { Snapshot } from '../src/api'

let db:Db,owner:string,member:string,other:string,family:string
const current=calendarWeek(),next=nextPlanningWeek(),previous=dateAt(current,-7).toISOString().slice(0,10)
const state=(actor=owner,start=current)=>read<Snapshot>(db,actor,start)
const manual={name:'Potatis',amount:3,unit:'st',group:groups[0]}

beforeAll(async()=>{
  db=await makeDb()
  owner=await newUser(db,'dev004-owner@example.test')
  member=await newUser(db,'dev004-member@example.test')
  other=await newUser(db,'dev004-other@example.test')
  await rpc(db,owner,'create',{name:'Ägare',family:'Testhushåll'})
  const invite=await rpc(db,owner,'invite')
  await rpc(db,member,'join',{name:'Medlem',token:invite.token})
  await rpc(db,other,'create',{name:'Annan',family:'Annat hushåll'})
  const dir=new URL('../supabase/staged/',import.meta.url)
  for(const file of (await readdir(dir)).filter(n=>n.endsWith('.sql')&&n<'202612110017').sort()) await db.exec(await readFile(new URL(file,dir),'utf8'))
  family=(await db.query<{family:string}>('select family from public.members where user_id=$1',[owner])).rows[0].family
  for(const start of [previous,current,next]){
    const {rows:[week]}=await db.query<{id:string}>("insert into public.weeks(family,start_on,settings,status,source) select id,$2,settings,'ready','reserve' from public.families where id=$1 returning id",[family,start])
    for(const day of [0,1]){
      const {rows:[recipe]}=await db.query<{id:string}>('insert into public.recipes(week,data) values($1,$2) returning id',[week.id,{name:'Middag '+day,portions:4,price:20,category:'Vegetariskt',tags:[],ingredients:[]}])
      for(const [position,name,amount,unit] of [[0,'potatis',day===0?0.8:0.6,'kg'],[1,'morot',day===0?0.9:0.3,'kg'],[2,day===0?'ris':'pasta',500,'g']]){
        await db.query('insert into public.ingredients values($1,$2,$3,$4,$5,$6)',[recipe.id,position,name,amount,unit,groups[0]])
      }
      const {rows:[proposal]}=await db.query<{id:string}>('insert into public.proposals(week,day,slot,recipe) values($1,$2,0,$3) returning id',[week.id,day,recipe.id])
      await db.query("insert into public.meals(week,day,proposal,portions,reason,original) values($1,$2,$3,4,'Enigt',$3)",[week.id,day,proposal.id])
    }
    await db.query('select public.mat_refresh_shopping($1)',[week.id])
  }
  await db.exec(await readFile(new URL('202612110017_custom_dinner.sql',dir),'utf8'))
},25000)
afterAll(async()=>{await db?.close()})

it('bevarar äldre veckor, kräver ägare och bekräftelse och spärrar överhoppade dagar',async()=>{
  const before=await state()
  const data={start:current,day:0,expected:before.meals[0].proposal,expectedName:null,confirmed:true}
  await expect(rpc(db,member,'customDinner',data)).rejects.toThrow(/ägare/)
  await expect(rpc(db,other,'customDinner',data)).rejects.toThrow(/Veckan/)
  await expect(rpc(db,owner,'customDinner',{...data,confirmed:false})).rejects.toThrow(/bekräfta/)
  await expect(rpc(db,owner,'customDinner',{...data,start:previous})).rejects.toThrow(/pågående/)
  await expect(rpc(db,owner,'customDinner',{...data,day:2})).rejects.toThrow(/ingen fastställd middag/)
  expect((await state()).meals).toEqual(before.meals)
  expect(mealEstimate(before.meals,before.proposals)).toEqual({known:2,count:2,total:160})
})

it('räknar om atomärt, sparar faktiskt val, skyddar mot parallella ändringar och bevarar export',async()=>{
  const start=current
  const initial=await state()
  const data={start,day:0,expected:initial.meals[0].proposal,expectedName:null,confirmed:true}
  await rpc(db,member,'item',{start,key:'potatis:g',patch:{checked:true}})
  await rpc(db,member,'item',{start,key:'morot:g',patch:{home:true}})
  await rpc(db,owner,'item',{start,key:'ris:g',patch:{checked:true}})
  const results=await Promise.allSettled([
    rpc(db,owner,'customDinner',data),
    rpc(db,owner,'customDinner',{...data,name:'Samtidigt val'}),
    rpc(db,member,'add',{start,...manual}),
  ])
  expect(results.map(x=>x.status)).toEqual(['fulfilled','rejected','fulfilled'])
  const after=await state(member)
  expect(after.meals[0]).toMatchObject({proposal:data.expected,customName:'Eget val'})
  expect(after.items).toEqual(expect.arrayContaining([
    expect.objectContaining({key:'potatis:g',amount:600,unit:'g',checked:true,purchasedAmount:1.4,purchasedUnit:'kg'}),
    expect.objectContaining({key:'morot:g',amount:300,home:true}),
    expect.objectContaining({key:'ris:g',amount:500,checked:true,carriedPurchased:true}),
    expect.objectContaining({...manual,manual:true}),
  ]))
  expect(mealEstimate(after.meals,after.proposals)).toEqual({known:1,count:2,total:80})
  expect(storeList(after.items,true).split('\n').sort()).toEqual(['Pasta 500 g','Potatis 3 st'])
  expect(listsokList(after.items,true).split('\n').sort()).toEqual(['Pasta','Potatis'])
  await expect(rpc(db,owner,'replace',{...data,proposal:data.expected})).rejects.toThrow(/inte bytas tillbaka/)
  await rpc(db,owner,'customDinner',{...data,expectedName:'Eget val',name:'Pannkakor'})
  expect((await state()).meals[0].customName).toBe('Pannkakor')
  expect((await state()).items).toEqual(after.items)
  expect((await state(owner,previous)).meals[0].customName).toBeUndefined()
  await rpc(db,owner,'customDinner',{...data,start:next,expected:(await state(owner,next)).meals[0].proposal})
  expect((await state(member,next)).meals[0].customName).toBe('Eget val')
  const revisions='select count(*)::int value from public.mat_household_updates where family=$1'
  expect(await query(db,'authenticated',member,revisions,[family])).toBe(1)
  expect(await query(db,'authenticated',other,revisions,[family])).toBe(0)
  await expect(query(db,'authenticated',member,'update public.mat_household_updates set revision=91')).rejects.toThrow(/permission denied/)
})

it('låter båda hantera separata manuella varor även före planering och efter avslutad vecka',async()=>{
  const unplanned=dateAt(current,14).toISOString().slice(0,10)
  for(const start of [unplanned,previous]){
    await rpc(db,member,'add',{start,...manual})
    const item=(await state(owner,start)).items.find(i=>i.manual)!
    expect(item).toMatchObject(manual)
    await rpc(db,owner,'item',{start,key:item.key,patch:{home:true}})
    expect((await state(member,start)).items.find(i=>i.key===item.key)?.home).toBe(true)
    const patch={name:'Kaffe',amount:500,unit:'g',group:groups[4]}
    await rpc(db,member,'item',{start,key:item.key,expected:manual,patch})
    await expect(rpc(db,owner,'item',{start,key:item.key,expected:manual,patch:{amount:4}})).rejects.toThrow(/ändrats/)
    expect((await state(owner,start)).items.find(i=>i.key===item.key)).toMatchObject({...patch,home:true})
    await rpc(db,owner,'item',{start,key:item.key,patch:{deleted:true}})
    await expect(rpc(db,member,'item',{start,key:item.key,patch:{amount:8}})).rejects.toThrow(/tagits bort/)
    expect(storeList((await state(member,start)).items,true)).not.toContain('Kaffe')
  }
})
