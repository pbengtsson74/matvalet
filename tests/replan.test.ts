import { expect, it } from 'vitest'
import type { Snapshot } from '../src/api'
import { dateAt, defaults, emptyPreferences, weekAt, type Recipe } from '../supabase/functions/_shared/domain.ts'
import { fallback } from '../supabase/functions/_shared/recipes.ts'
import { nextPlanningWeek } from '../supabase/functions/_shared/schedule.ts'
import { makeDb, migrateDb, newUser, publish, query, read, rpc, type Claim } from './db.ts'

it('planerar tom vecka efter nästa kalendervecka utan Cron, med serverstyrd roll och pauser',async()=>{
  const db=await makeDb()
  try {
    const owner=await newUser(db,'owner@future.test'), member=await newUser(db,'member@future.test')
    await rpc(db,owner,'create',{name:'Admin',family:'Test'})
    await rpc(db,member,'join',{name:'Medlem',token:(await rpc(db,owner,'invite')).token})
    const start=dateAt(nextPlanningWeek(),7).toISOString().slice(0,10)
    const claim=(actor:string,week=start,manual=true)=>query<Claim|null>(db,'service_role',null,
      'select public.mat_claim_for_week($1,$2,false,$3,false) value',[actor,manual,week])
    expect(await read<Snapshot>(db,member,start)).toMatchObject({status:'waiting',canPlan:true,admin:false})
    await expect(claim(member)).rejects.toThrow(/administratör/)
    expect(await claim(owner,start,false)).toBeNull()
    await rpc(db,member,'pause',{from:start,to:dateAt(start,6).toISOString().slice(0,10),paused:true,confirmed:true})
    expect(await claim(owner)).toBeNull()
    const day=dateAt(start,1).toISOString().slice(0,10)
    await rpc(db,member,'pause',{from:day,to:day,paused:false,confirmed:true})
    const plan=await claim(owner)
    expect(plan?.settings.days).toEqual([1])
    await publish(db,plan!)
    expect(await read<Snapshot>(db,member,start)).toMatchObject({status:'open',activeDays:[1],votes:{}})
    expect(await claim(owner,dateAt(start,-28).toISOString().slice(0,10))).toBeNull()
  } finally {await db.close()}
})

it.each([['innevarande',weekAt(new Date(),7)],['kommande',nextPlanningWeek()]] as const)('arkiverar v0.1.0-matsedeln för %s vecka först efter lyckad omplanering',async(_period,start)=>{
  const baseline='202612110001_matvalet.sql'
  const db=await makeDb(baseline)
  try {
    const owner=await newUser(db,'owner@replan.test'), member=await newUser(db,'member@replan.test')
    const outsider=await newUser(db,'outsider@replan.test')
    await rpc(db,owner,'create',{name:'Admin',family:'Test'})
    await rpc(db,member,'join',{name:'Medlem',token:(await rpc(db,owner,'invite')).token})
    await rpc(db,outsider,'create',{name:'Annan',family:'Utanför'})
    const family=(await db.query<{family:string}>('select family from public.members where user_id=$1',[owner])).rows[0].family
    const legacy={...defaults,days:[0],options:2,ai:false}
    const other=dateAt(start,-14).toISOString().slice(0,10)
    const insertWeek=async(date:string)=>{
      const week=(await db.query<{id:string}>(`insert into public.weeks(family,start_on,settings,status,source)
        values($1,$2,$3,'ready','reserve') returning id`,[family,date,legacy])).rows[0].id
      const recipes=fallback(legacy,[emptyPreferences],[],date)
      const choices=[]
      for(const [slot,recipe] of recipes.entries()) {
        const {ingredients,...data}=recipe
        const {id}=(await db.query<{id:string}>('insert into public.recipes(week,data) values($1,$2) returning id',[week,data])).rows[0]
        for (const [index,ingredient] of ingredients.entries()) await db.query(
          'insert into public.ingredients(recipe,position,name,amount,unit,shop_group) values($1,$2,$3,$4,$5,$6)',
          [id,index+1,ingredient.name,ingredient.amount,ingredient.unit,ingredient.group])
        choices.push((await db.query<{id:string}>('insert into public.proposals(week,day,slot,recipe) values($1,0,$2,$3) returning id',[week,slot,id])).rows[0].id)
      }
      await db.query("insert into public.meals(week,day,proposal,portions,reason,original) values($1,0,$2,4,'Test',$2)",[week,choices[0]])
      await db.query('insert into public.votes values($1,0,$2,$3),($1,0,$4,$5)',[week,owner,choices[0],member,choices[1]])
      await db.query('insert into public.ballots values($1,$2),($1,$3)',[week,owner,member])
      await db.query(`insert into public.shopping(week,key,name,amount,unit,shop_group,checked,manual)
       values($1,'legacy','Potatis',1,'kg','Frukt och grönt',true,false),
             ($1,'custom','Extra',1,'st','Övrigt',false,true)`,[week])
      return choices
    }
    const original=await insertWeek(start)
    await insertWeek(other)
    await migrateDb(db,baseline)
    const originalMenu=await read<Snapshot>(db,owner,start)
    expect(originalMenu).toMatchObject({status:'ready',admin:true,canPlan:true,activeDays:[0]})
    const unaffected=await read<Snapshot>(db,owner,other)
    expect(unaffected.canPlan).toBe(false)
    const reserve=(actor:string,ack:boolean)=>query<Claim|null>(db,'service_role',null,
      'select public.mat_claim_week_plan($1,true,false,$2,false,null,null,null,$3) value',[actor,start,ack])
    await expect(reserve(member,true)).rejects.toThrow(/administratör/)
    await expect(reserve(owner,false)).rejects.toThrow(/avbockade/)
    const attempt=await reserve(owner,true)
    expect((await read<Snapshot>(db,owner,start)).replanning).toBe(true)
    const failed=await query<boolean>(db,'service_role',null,
      "select public.mat_publish($1,'reserve','{}','[]','Avbruten generering') value",[attempt!.lease])
    expect(failed).toBe(false)
    expect((await read<Snapshot>(db,member,start)).meals).toEqual(originalMenu.meals)
    const concurrent=(await Promise.all([reserve(owner,true),reserve(owner,true)])).filter((c):c is Claim=>!!c)
    expect(concurrent).toHaveLength(1)
    await publish(db,concurrent[0])
    const ready=await read<Snapshot>(db,member,start)
    expect(ready).toMatchObject({status:'open',votes:{},results:[],meals:[],items:[{key:'custom'}]})
    expect(ready.members.every(person=>!person.done)).toBe(true)
    expect(ready.proposals.every(p=>!original.includes(p.id))).toBe(true)
    expect(ready.archivedPlans).toHaveLength(1)
    const archived=await query<Snapshot>(db,'authenticated',member,'select public.mat_archived_plan($1) value',[ready.archivedPlans![0].id])
    expect(archived).toMatchObject({archived:true,status:'ready',votes:{0:original[1]},results:[],meals:originalMenu.meals})
    expect(archived.items.find(item=>item.key==='legacy')?.checked).toBe(true)
    await expect(query(db,'authenticated',outsider,'select public.mat_archived_plan($1) value',[ready.archivedPlans![0].id])).rejects.toThrow(/kunde inte hittas/)
    for(const user of [owner,member]) {
      await rpc(db,user,'vote',{start,day:0,proposal:ready.proposals[0].id})
      await rpc(db,user,'confirm',{start})
    }
    const updated=await read<Snapshot>(db,owner,start)
    expect(updated).toMatchObject({status:'ready',meals:[{proposal:ready.proposals[0].id}],archivedPlans:ready.archivedPlans})
    expect(updated.items.some(item=>item.key==='custom')).toBe(true)
    expect(updated.items.some(item=>item.key==='legacy')).toBe(false)
    expect((await read<Snapshot>(db,member,start)).meals).toEqual(updated.meals)
    const still=await read<Snapshot>(db,owner,other)
    expect(still.meals).toEqual(unaffected.meals)
    expect(still.votes).toEqual(unaffected.votes)
    expect(still.items).toEqual(unaffected.items)
    const recipe=updated.proposals.find(p=>p.id===updated.meals[0].proposal)?.recipe as Recipe
    expect(recipe.price).toBeGreaterThan(0)
  } finally {await db.close()}
})
