import {readdir,readFile} from 'node:fs/promises'
import {afterAll,beforeAll,expect,test} from 'vitest'
import {makeDb,newUser,query,rpc,type Db} from './db'
import {calendarWeek} from '../supabase/functions/_shared/schedule.ts'

let db:Db, week:string, local:string, external:string
const cleanup=(complete:boolean)=>query(db,'service_role',null,
  "select public.mat_receptapi_cleanup(removed => array[]::text[], complete => $1) value",[complete])
const ready=()=>query<boolean>(db,'service_role',null,'select public.mat_receptapi_ready() value')

beforeAll(async()=>{
  db=await makeDb()
  const owner=await newUser(db,'retention-probe@example.test')
  await rpc(db,owner,'create',{name:'Ägare',family:'Syntetisk'})
  const dir=new URL('../supabase/staged/',import.meta.url)
  for(const file of (await readdir(dir)).filter(n=>n.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file,dir),'utf8'))
  }
  week=(await db.query<{id:string}>(
    "insert into public.weeks(family,start_on,settings,status,source) select id,$1,settings,'ready','reserve' from public.families returning id",
    [calendarWeek()],
  )).rows[0].id
  for(const day of [0,1]){
    const recipe=(await db.query<{id:string}>('insert into public.recipes(week,data) values($1,$2) returning id',
      [week,{name:day===0?'Intern middag':'Extern middag',portions:4,ingredients:[],steps:[],category:'Kyckling'}])).rows[0].id
    const proposal=(await db.query<{id:string}>(
      'insert into public.proposals(week,day,slot,recipe) values($1,$2,0,$3) returning id',[week,day,recipe])).rows[0].id
    await db.query("insert into public.meals(week,day,proposal,portions,reason,original) values($1,$2,$3,4,'Enigt',$3)",[week,day,proposal])
    if(day===0) local=recipe
    else external=recipe
  }
  await db.query(
    "insert into public.ingredients values($1,0,'potatisar',200,'g','Frukt och grönt'),($1,1,'potatis',0.3,'kg','Frukt och grönt'),($2,0,'extern vara',100,'g','Frukt och grönt')",
    [local,external],
  )
  await db.query("insert into public.shopping(week,key,name,amount,unit,shop_group,manual) values($1,'manual:probe','Manuell vara',1,'st','Övrigt',true)",[week])
  await db.query('select public.mat_refresh_shopping($1)',[week])
},25000)
afterAll(async()=>{await db?.close()})

const expire=()=>db.query(
  "update public.recipes set data=data||jsonb_build_object('external',jsonb_build_object('slug','probe','expiresAt',now()-interval '1 second')) where id=$1",
  [external],
)

test('kontroll: tom borttagningslista slutför underhåll med giltiga blandade varor',async()=>{
  await cleanup(false)
  const since=await query(db,'service_role',null,'select public.mat_receptapi_begin_maintenance() value')
  expect(since).toBeTruthy()
  expect(await ready()).toBe(false)
  await expire()
  await cleanup(true)
  expect(await ready()).toBe(true)
  const items=(await db.query<{name:string;amount:string}>('select name,amount::text from public.shopping order by name')).rows
  expect(items.map(i=>[i.name,Number(i.amount)])).toEqual([['Manuell vara',1],['potatis',500]])
})

test('avgränsad hypotes: tvetydig äldre namn–enhet kan ge 21000 i inköpsuppdateringen',async()=>{
  // The text columns allow these pairs, but "del:g" is not a supported
  // ingredient unit. This is a diagnostic reproduction, not staging evidence.
  await query(db,'service_role',null,'select public.mat_receptapi_cleanup(purge_all => true) value')
  await cleanup(false)
  expect(await query(db,'service_role',null,'select public.mat_receptapi_begin_maintenance() value')).toBeTruthy()
  await db.query(
    "insert into public.ingredients values($1,2,'potatis:del',10,'g','Frukt och grönt'),($1,3,'potatis',20,'del:g','Frukt och grönt')",
    [local],
  )
  await expire()
  await expect(cleanup(true)).rejects.toMatchObject({
    code:'21000',
    message:expect.stringMatching(/ON CONFLICT DO UPDATE command cannot affect row a second time/),
    where:expect.stringContaining('mat_refresh_shopping'),
  })
  const {rows}=await db.query<{external:boolean}>("select data ? 'external' as external from public.recipes where id=$1",[external])
  expect(rows).toEqual([{external:true}])
  expect(await ready()).toBe(false)
})
