import { dateAt, mondayOf } from './domain.ts'

export const slots = ['generate','tuesday','wednesday','shopping'] as const
export const notices = ['generate','tuesday','wednesday','ready','shopping'] as const
export type Slot = typeof slots[number]
export type Notice = typeof notices[number]
export type Schedule = { [K in Slot]: { enabled:boolean; day:number; time:string } } & { ready:boolean }

export const defaultSchedule:Schedule = {
  generate:{enabled:true,day:0,time:'18:00'},
  tuesday:{enabled:true,day:1,time:'19:00'},
  wednesday:{enabled:true,day:2,time:'18:00'},
  shopping:{enabled:true,day:3,time:'15:00'},
  ready:true,
}
export const noticeLabels:Record<Notice,string> = {
  generate:'Nya matförslag',tuesday:'Första röstningspåminnelsen',wednesday:'Sista röstningspåminnelsen',
  shopping:'Handlingspåminnelse',ready:'Färdig matsedel',
}
export function noticeMessage(kind:Notice, remaining=0, ready=false) {
  switch(kind) {
    case 'generate':return {title:'Vad ska vi äta nästa vecka?',body:'Nästa veckas matförslag väntar på dig. Rösta på dina favoriter!',view:'vote'}
    case 'tuesday':return {title:'Har du glömt att rösta?',body:'Du har ännu inte bekräftat dina matval inför nästa vecka.',view:'vote'}
    case 'ready':return {title:'Nästa veckas matsedel är klar!',body:'Båda har röstat. Handlingslistan är redo.',view:'shop'}
    case 'shopping':if(ready) return {title:'Dags att handla!',body:`Det finns fortfarande ${remaining} varor kvar på nästa veckas handlingslista.`,view:'shop'}
  }
  return {title:'Dags att bestämma matsedeln!',body:kind==='shopping'?'Bekräfta dina matval inför nästa vecka.':'Bekräfta dina matval så att vi hinner handla imorgon.',view:'vote'}
}

export function nextPlanningWeek(at=new Date()) {
  const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short'}).format(at)
  return dateAt(mondayOf(local),7).toISOString().slice(0,10)
}
