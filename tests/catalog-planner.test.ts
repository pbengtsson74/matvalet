import { describe, expect, it } from 'vitest'
import { defaults, emptyPreferences, type Preferences, type Settings } from '../supabase/functions/_shared/domain'
import { dishGroupOf, eligibleRecipes, finalizedGroups, planRecipes, planningCatalog, RecipeSelectionError } from '../src/catalog/planner'

const prefs=[emptyPreferences]
const slots=(days:number[],options:number)=>days.flatMap(day=>Array.from({length:options},(_,slot)=>({day,slot})))
const seeded=(initial:number)=>{
  let state=initial
  return ()=>((state=(state*1664525+1013904223)>>>0)/2**32)
}
const plan=(settings:Settings,history=new Set<string>(),favorites=new Set<string>(),random=seeded(71)) =>
  planRecipes({settings,history,favorites,preferences:prefs,slots:slots(settings.days,settings.options),random})

describe('MAT-021–024',()=>{
  it('uses only distinct reviewed dishes across every active day and replacement',()=>{
    const settings={...defaults,days:[0,2,6]}
    const proposed=plan(settings)
    expect(proposed.map(p=>p.day)).toEqual([0,0,0,2,2,2,6,6,6])
    const [replaced,...kept]=proposed.map((p,id)=>({...p,id:String(id)}))
    const [fresh]=planRecipes({settings,preferences:prefs,history:new Set(),favorites:new Set(),kept,replaced:[replaced],
      slots:[replaced],random:seeded(72)})
    expect(proposed.map(p=>p.recipe.dishGroup)).not.toContain(fresh.recipe.dishGroup)
    expect(new Set([...proposed,...kept].map(p=>p.recipe.dishGroup)).size).toBe(9)
  })

  it('reports exact aliases and leaves uncertain matches separate',()=>{
    const recipe=plan({...defaults,days:[0],options:2})[0].recipe
    const history=finalizedGroups(['Korv Stroganoff med ris','Korvstroganoff med rökt skinka','Citronkyckling']
      .map(name=>({...recipe,name,dishGroup:undefined})))
    expect(history.groups.has(dishGroupOf({name:'Korvstroganoff med ris'})!)).toBe(true)
    expect(history.groups.has(dishGroupOf({name:'Krämig citronkyckling'})!)).toBe(true)
    expect(history.unmatched).toEqual(['Korvstroganoff med rökt skinka'])
  })

  it('enforces ingredient, label, time and budget filters even for favorites',()=>{
    const preferences=[emptyPreferences,{...emptyPreferences,allergies:['Allergi mot soja','mjölkprotein'],avoid:['ägg']}]
    const settings={...defaults,minutes:25,maxPerPortion:30}
    const eligible=eligibleRecipes(planningCatalog,settings,preferences)
    expect(eligible.map(r=>r.name)).not.toContain('Korvstroganoff med ris')
    expect(eligible.length).toBeGreaterThan(0)
    expect(eligible.every(r=>r.minutes<=25&&r.price<=30)).toBe(true)
    const preferred=new Set(planningCatalog.map(r=>r.dishGroup))
    expect(()=>planRecipes({settings:{...settings,maxPerPortion:1},preferences,history:preferred,favorites:preferred,
      slots:slots([0],2)})).toThrow(/bara 0/)
  })

  it('diagnostiserar pris, tid, historik och katalogbrist utan att välja förslag',()=>{
    const options=slots([0],3)
    const verify=(settings:Settings,kind:string,entries=planningCatalog,history=new Set<string>())=>{
      try {
        planRecipes({settings,slots:options,entries,preferences:prefs,history,favorites:new Set()})
        throw new Error('Urvalet borde ha stoppats.')
      } catch(error) {
        expect(error).toBeInstanceOf(RecipeSelectionError)
        expect((error as RecipeSelectionError).shortage).toMatchObject({cause:{kind},required:3})
      }
    }
    verify({...defaults,maxPerPortion:1},'price')
    verify({...defaults,minutes:5},'time')
    verify(defaults,'history',planningCatalog,new Set(planningCatalog.map(r=>r.dishGroup)))
    verify({...defaults,exclude:[]},'catalog',planningCatalog.slice(0,1))
  })

  it('deduplicates equivalent versions across different sources and excludes pending entries',()=>{
    const approved=planningCatalog[0]
    const entries=[approved,{...approved,id:'annan-utgava',version:2},
      {...approved,id:'ej-godkand',dishGroup:'ej-godkand',status:'pending' as const}]
    expect(()=>planRecipes({entries,settings:defaults,preferences:prefs,history:new Set(),favorites:new Set(),
      slots:slots([0],2)})).toThrow(/bara 1/)
  })

  it('simulates twelve weeks with a separate synthetic catalog and reports real filter capacity',()=>{
    const template=planningCatalog.find(entry=>entry.dishGroup==='kyckling-med-rostade-rotfrukter')!
    const entries=Array.from({length:100},(_,i)=>({...template,id:'syntet-'+i,dishGroup:'syntet-'+i}))
    const settings={...defaults,days:[0,1,2,3,4],options:3}
    const history=new Set<string>()
    const favorites=new Set<string>()
    for(let week=0;week<12;week++){
      const picks=planRecipes({entries,settings,preferences:prefs,history,favorites,slots:slots(settings.days,settings.options),random:seeded(week+100)})
      expect(new Set(picks.map(p=>p.recipe.dishGroup)).size).toBe(15)
      expect(picks.every(p=>!history.has(p.recipe.dishGroup)||favorites.has(p.recipe.dishGroup))).toBe(true)
      for(const proposal of picks.filter(p=>p.slot===0)) history.add(proposal.recipe.dishGroup)
      if(week===0) favorites.add(picks[0].recipe.dishGroup)
    }
    const filters: [string,Settings,Preferences[]][]=[
      ['utan uteslutningar',{...defaults,exclude:[]},prefs],
      ['standard',defaults,prefs],
      ['mjölk och gluten',defaults,[{...emptyPreferences,allergies:['mjölk','gluten']}]],
      ['30 minuter och 25 kr',{...defaults,minutes:30,maxPerPortion:25},prefs],
      ['mjölk, gluten, 25 minuter och 25 kr',{...defaults,minutes:25,maxPerPortion:25},[{...emptyPreferences,allergies:['mjölk','gluten']}]],
    ]
    const counts=filters.map(([label,config,members])=>[label,new Set(eligibleRecipes(planningCatalog,config,[...members]).map(r=>r.dishGroup)).size])
    const realHistory=new Set<string>()
    let completed=0
    let shortage=''
    for(let week=0;week<10;week++) {
      try {
        const proposals=plan(defaults,realHistory,new Set(),seeded(45+week))
        for(const picked of proposals.filter(p=>p.slot===0)) realHistory.add(picked.recipe.dishGroup!)
        completed++
      } catch(error) {
        shortage=(error as Error).message
        break
      }
    }
    expect(completed).toBeGreaterThan(2)
    expect(shortage).toMatch(/Befintlig planering behålls/)
    console.info(JSON.stringify({counts,syntheticWeeks:12,realWeeks:completed,shortage}))
  })
})
