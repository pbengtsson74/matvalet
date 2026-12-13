import { describe, expect, it } from 'vitest'
import { groceries } from '../supabase/functions/_shared/domain.ts'
import { recipePricing } from '../supabase/functions/_shared/pricing.ts'
import { allergenReview, approvedRecipes, catalog, pilotRecipe, restrictionMatches, reviewTransition, sources, validateEntry } from '../supabase/functions/_shared/catalog/catalog.ts'

const own=approvedRecipes(catalog).find(entry=>entry.id==='citronkyckling')!
const wiki=approvedRecipes(catalog).find(entry=>entry.source==='wikibooks')!

describe('MAT-020 receptkatalog',()=>{
  it('har 12 skilda granskade rättgrupper med entydiga versioner och verifierbar källinformation',()=>{
    expect(approvedRecipes(catalog)).toHaveLength(12)
    expect(new Set(approvedRecipes(catalog).map(entry=>entry.dishGroup)).size).toBe(12)
    expect(new Set(catalog.map(entry=>entry.id+':'+entry.version)).size).toBe(catalog.length)
    for(const entry of catalog) expect(validateEntry(entry),entry.id).toEqual([])
    expect(own.version).toBe(2)
    expect(wiki.sourceRevision).toContain('oldid=21243')
    expect(sources.wikibooks.license).toBe('CC BY-SA 4.0')
    expect(wiki.image).toBe('none')
  })
  it('stoppar felaktiga mått, tillagningstid, portioner, steg, bild och okända allergenfält',()=>{
    expect(validateEntry({...own,recipe:{...own.recipe,portions:0,minutes:0,steps:[],ingredients:[{name:'okänd sås',unit:'klyfta',amount:0,group:'Okänt'}]}}))
      .toEqual(expect.arrayContaining(['Ogiltigt portionsantal.','Ogiltig tillagningstid.','Tillagningssteg saknas eller är ogiltiga.','Ogiltig ingrediens, mängd eller enhet.','Minst en ingrediens saknar allergengranskning.']))
    expect(validateEntry({...wiki,image:'local-category'})).toContain('Bilden saknar godkänd rättighetskälla.')
    expect(validateEntry({...wiki,sourceRevision:'https://sv.wikibooks.org/wiki/Kokboken/Pannkaka'})).toContain('Wikibooks-revisionen saknar licenskontroll.')
  })
  it('matchar deklarerade allergener, möjliga allergener och specifika uteslutningar',()=>{
    expect(allergenReview(wiki.recipe.ingredients).contains).toEqual(['gluten','mjölk','ägg'])
    expect(restrictionMatches(wiki,['celiaki','laktos','gul lök'])).toEqual(['celiaki','laktos'])
    const stroganoff=catalog.find(entry=>entry.id==='korvstroganoff')!
    expect(restrictionMatches(stroganoff,['gul lök','senap','rödlök'])).toEqual(['gul lök','senap'])
  })
  it('bevarar senaste godkända version vid utkast och avvisning men faller inte tillbaka efter avpublicering',()=>{
    const draft={...own,version:3,status:'pending' as const}
    expect(approvedRecipes([own,draft])).toEqual([own])
    expect(approvedRecipes([own,{...draft,status:'rejected'}])).toEqual([own])
    expect(approvedRecipes([own,{...draft,status:'withdrawn'}])).toEqual([])
    expect(approvedRecipes([own,{...draft,status:'approved',image:'none'}])[0].version).toBe(3)
    expect(approvedRecipes([{...own,recipe:{...own.recipe,steps:[]}}])).toEqual([])
    expect(reviewTransition('pending','rejected')).toBe(true)
    expect(reviewTransition('approved','withdrawn')).toBe(true)
    expect(reviewTransition('rejected','approved')).toBe(false)
  })
  it('skalar kostnad och handlingslista med den befintliga modellen utan extern prisbok',()=>{
    const four=pilotRecipe(own,4)
    const eight=pilotRecipe(own,8)
    expect(eight.ingredients[0].amount).toBe(four.ingredients[0].amount*2)
    expect(eight.pricing.total).toBeCloseTo(four.pricing.total*2,1)
    expect(eight.pricing.areas).toEqual([])
    const items=groceries([{day:0,proposal:'a',portions:8,reason:''}],[{id:'a',day:0,slot:0,recipe:eight}])
    expect(items.find(item=>item.name==='kycklingfilé')).toMatchObject({amount:1,unit:'kg'})
    expect(recipePricing(items).total).toBeCloseTo(eight.pricing.total,1)
  })
})
