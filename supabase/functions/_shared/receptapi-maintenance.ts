import {ReceptApiError, type receptApiClient} from './receptapi.ts'

type MaintenanceResult={
  data:unknown
  error:{code?:unknown;message?:unknown}|null
  status:number
}
type MaintenanceService={
  rpc(name:'mat_receptapi_cleanup'|'mat_receptapi_begin_maintenance'|'mat_receptapi_ready',
    args?:{removed?:string[];complete?:boolean;purge_all?:boolean}):PromiseLike<MaintenanceResult>
}

function logRpcFailure(phase:string,result:MaintenanceResult) {
  const raw=result.error?.code
  const code=typeof raw==='string'&&/^(PGRST[0-9]{3}|[0-9][A-Z0-9]{4}|[A-Z][0-9][A-Z0-9]{3})$/.test(raw)?raw:'UNKNOWN'
  const status=Number.isInteger(result.status)&&result.status>=0&&result.status<=599?result.status:0
  console.error(`ReceptAPI: ${phase} failed (rpc_code=${code}, http_status=${status})`)
}

function cardinalityKind(result:MaintenanceResult) {
  if(result.error?.code!=='21000') return undefined
  const message=result.error.message
  if(message==='ON CONFLICT DO UPDATE command cannot affect row a second time') return 'conflict'
  if(message==='more than one row returned by a subquery used as an expression') return 'scalar_subquery'
  return 'unclassified'
}

export async function maintainReceptApi(service:MaintenanceService,receptApi:Pick<ReturnType<typeof receptApiClient>,'removed'>,receptEnabled:boolean) {
  const cleanup=await service.rpc(
    'mat_receptapi_cleanup',{purge_all:!receptEnabled}
  )
  if(cleanup.error) {
    logRpcFailure('initial cleanup',cleanup)
    return
  }
  if(!receptEnabled) return

  const begin=await service.rpc(
    'mat_receptapi_begin_maintenance'
  )
  if(begin.error) {
    logRpcFailure('maintenance start',begin)
    return
  }
  const since=begin.data
  if(typeof since!=='string') return

  try {
    const removed=await receptApi.removed(since)
    const completion=await service.rpc(
      'mat_receptapi_cleanup',{removed,complete:true}
    )
    if(completion.error) {
      logRpcFailure('maintenance completion',completion)
      return cardinalityKind(completion)
    }
    const ready=await service.rpc('mat_receptapi_ready')
    if(ready.error) {
      logRpcFailure('readiness verification',ready)
      return
    }
    if(ready.data!==true) {
      console.error('ReceptAPI: readiness verification failed')
      return
    }
    console.info('ReceptAPI: maintenance completed')
  } catch(error) {
    if(error instanceof ReceptApiError) {
      console.error('ReceptAPI: HTTP or validation status',error.status)
      if(error.status===401) {
        const purge=await service.rpc(
          'mat_receptapi_cleanup',{purge_all:true}
        )
        if(purge.error) logRpcFailure('purge',purge)
      }
    } else if(error instanceof Error) {
      const kind=['TimeoutError','AbortError','TypeError','SyntaxError']
        .includes(error.name)?error.name:'UnknownError'
      console.error('ReceptAPI: request failed',kind)
    } else {
      console.error('ReceptAPI: unknown failure')
    }
  }
}
