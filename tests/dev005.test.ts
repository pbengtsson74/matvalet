import { readdir,readFile } from 'node:fs/promises'
import { expect,test } from 'vitest'
import { makeDb,newUser,query,rpc } from './db'
import { calendarWeek,nextPlanningWeek } from '../supabase/functions/_shared/schedule'
import { dateAt } from '../supabase/functions/_shared/domain'

test('018 visar endast faktisk avslutad middag i eget hushåll och tar bort favoriter från planering',async()=>{
  const db=await makeDb()
  try {
    const owner=await newUser(db,'dev005-owner@example.test')
    const member=await newUser(db,'dev005-member@example.test')
    const other=await newUser(db,'dev005-other@example.test')
    await rpc(db,owner,'create',{name:'Ägare',family:'Historia'})
    const invite=await rpc(db,owner,'invite')
    await rpc(db,member,'join',{name:'Medlem',token:invite.token})
    await rpc(db,other,'create',{name:'Annan',family:'Annan familj'})
    const dir=new URL('../supabase/staged/',import.meta.url)
    for(const file of (await readdir(dir)).filter(n=>n.endsWith('.sql')&&n<'202612110018').sort()) await db.exec(await readFile(new URL(file,dir),'utf8'))
    await rpc(db,owner,'preferences',{name:'Ägare',preferences:{avoid:['selleri'],allergies:['mjölk'],favorites:['Hemlig favorit']}})
    const current=calendarWeek()
    const previous=dateAt(current,-7).toISOString().slice(0,10)
    for(const start of [previous,current]){
      const {rows:[week]}=await db.query<{id:string}>("insert into public.weeks(family,start_on,settings,status,source) select f.id,$2,f.settings,'ready','reserve' from public.families f join public.members m on m.family=f.id where m.user_id=$1 returning weeks.id",[owner,start])
      for(const day of [0,1]){
        const {rows:[recipe]}=await db.query<{id:string}>('insert into public.recipes(week,data) values($1,$2) returning id',[week.id,{name:'Middag '+day,dishGroup:'intern-'+day,category:'Kyckling',tags:[],ingredients:[]}])
        const {rows:[proposal]}=await db.query<{id:string}>('insert into public.proposals(week,day,slot,recipe) values($1,$2,0,$3) returning id',[week.id,day,recipe.id])
        await db.query("insert into public.meals(week,day,proposal,portions,reason,original,custom_name) values($1,$2,$3,4,'Enigt',$3,$4)",[week.id,day,proposal.id,day===1?'Middag hos vänner':null])
      }
    }
    await db.exec(await readFile(new URL('202612110018_dinner_history.sql',dir),'utf8'))
    const history='select public.mat_dinner_history() value'
    const expected=[
      {date:dateAt(previous,1).toISOString().slice(0,10),name:'Middag hos vänner'},
      {date:previous,name:'Middag 0',dishGroup:'intern-0'},
    ]
    expect(await query(db,'authenticated',owner,history)).toEqual(expected)
    expect(await query(db,'authenticated',member,history)).toEqual(expected)
    expect(await query(db,'authenticated',other,history)).toEqual([])
    await expect(query(db,'anon',null,history)).rejects.toThrow(/permission denied/)
    const start=nextPlanningWeek()
    const claim=await query<{prefs:unknown[];catalogHistory:unknown[]}>(db,'service_role',null,
      'select public.mat_claim_week_plan($1,true,false,$2,false,null,null,null,null) value',[owner,start])
    expect(claim.prefs).toContainEqual({avoid:['selleri'],allergies:['mjölk'],favorites:[]})
    expect(claim.catalogHistory).toContainEqual({name:'Middag 0',dishGroup:'intern-0'})
    expect(claim.catalogHistory).toContainEqual({name:'Middag hos vänner'})
    expect(JSON.stringify(claim)).not.toContain('Hemlig favorit')
    const saved=await db.query<{favorites:string[]}>("select preferences->'favorites' favorites from public.members where user_id=$1",[owner])
    expect(saved.rows[0].favorites).toEqual(['Hemlig favorit'])
  } finally {await db.close()}
},25000)
