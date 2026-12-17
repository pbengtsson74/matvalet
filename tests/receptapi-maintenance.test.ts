import {createClient} from '@supabase/supabase-js'
import {expect,test,vi} from 'vitest'
import {maintainReceptApi} from '../supabase/functions/_shared/receptapi-maintenance.ts'
import {receptApiClient} from '../supabase/functions/_shared/receptapi.ts'
import {receptApiAttribution} from '../supabase/functions/_shared/receptapi-source.ts'

const since='2026-11-17T00:00:00.000Z'

test.each([
  {name:'tom borttagningslista',code:null,expectedCode:null},
  {name:'RPC-fel med SQLSTATE',code:'57014',expectedCode:'57014'},
  {name:'skalär underfråga',code:'21000',expectedCode:'21000',message:'more than one row returned by a subquery used as an expression',kind:'scalar_subquery'},
  {name:'dubblerad UPSERT',code:'21000',expectedCode:'21000',message:'ON CONFLICT DO UPDATE command cannot affect row a second time',kind:'conflict'},
  {name:'okänt cardinality-fel',code:'21000',expectedCode:'21000',kind:'unclassified'},
  {name:'osäkert felfält',code:'syntetisk-hemlighet',expectedCode:'UNKNOWN'},
])('underhåll via Supabase-klienten: $name',async({code,expectedCode,message,kind})=>{
  const calls:unknown[]=[]
  const dbFetch=vi.fn<typeof fetch>(async(input,init)=>{
    const rpc=new URL(String(input)).pathname.split('/').at(-1)
    expect(init?.method).toBe('POST')
    const body=JSON.parse(String(init?.body))
    calls.push([rpc,body])
    if(rpc==='mat_receptapi_begin_maintenance') return Response.json(since)
    if(rpc==='mat_receptapi_reserve'||rpc==='mat_receptapi_ready') return Response.json(true)
    if(rpc==='mat_receptapi_cleanup') {
      if(body.complete&&code) return Response.json({code,message:message??'syntetisk-hemlighet',details:'receptdetaljer'}, {status:500})
      return new Response(null,{status:204})
    }
    throw new Error('Oväntat RPC-anrop')
  })
  const apiFetch=vi.fn<typeof fetch>(async input=>{
    const url=new URL(String(input))
    calls.push([url.pathname,url.searchParams.get('since'),url.searchParams.get('limit'),url.searchParams.get('offset')])
    return Response.json({data:[],meta:{attribution:receptApiAttribution,total:0}})
  })
  const db=createClient('https://staging.example.test','syntetisk-nyckel',{
    auth:{persistSession:false,autoRefreshToken:false},global:{fetch:dbFetch},
  })
  const api=receptApiClient('syntetisk-api-nyckel',async pool=>(await db.rpc('mat_receptapi_reserve',{pool})).data===true,apiFetch)
  const error=vi.spyOn(console,'error').mockImplementation(()=>{})
  const info=vi.spyOn(console,'info').mockImplementation(()=>{})
  try {
    expect(await maintainReceptApi(db,api,true)).toBe(kind)
    expect(calls).toEqual([
      ['mat_receptapi_cleanup',{purge_all:false}],['mat_receptapi_begin_maintenance',{}],
      ['mat_receptapi_reserve',{pool:'maintenance'}],['/api/v1/recipes/removed',since,'1000','0'],
      ['mat_receptapi_cleanup',{removed:[],complete:true}],
      ...(!code?[['mat_receptapi_ready',{}]]:[]),
    ])
    if(code) {
      expect(error.mock.calls).toEqual([[`ReceptAPI: maintenance completion failed (rpc_code=${expectedCode}, http_status=500)`]])
      expect(info).not.toHaveBeenCalled()
    } else {
      expect(error).not.toHaveBeenCalled()
      expect(info).toHaveBeenCalledWith('ReceptAPI: maintenance completed')
    }
  } finally {error.mockRestore();info.mockRestore()}
})
