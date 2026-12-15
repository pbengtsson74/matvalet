import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {describe,expect,test} from 'vitest'
import {dishImages,foodFiles} from '../src/food-registry'
import {matchFoodImage} from '../src/food'
import own from '../supabase/functions/_shared/catalog/own-recipes.json'
import {expandedRecipes} from '../supabase/functions/_shared/catalog/expanded-recipes.ts'
import {planningCatalog} from '../supabase/functions/_shared/catalog/planner.ts'

const handover = 'docs/dev-006c/'
const rows = (file:string) => readFileSync(handover+file,'utf8').trim().split(/\r?\n/).slice(1).map(line=>line.split(';'))
const mappings = rows('receptkopplingar.csv')
const manifest = rows('manifest.csv')
const reserves = ['IMG-002','IMG-020','IMG-021','IMG-023','IMG-024']

function dimensions(bytes:Buffer):number[] {
  expect(bytes.toString('ascii',0,4)).toBe('RIFF')
  expect(bytes.readUInt32LE(4)+8).toBe(bytes.length)
  expect(bytes.toString('ascii',8,12)).toBe('WEBP')
  const chunk=bytes.toString('ascii',12,16)
  if(chunk==='VP8X') return [bytes.readUIntLE(24,3)+1,bytes.readUIntLE(27,3)+1]
  if(chunk==='VP8L') {
    expect(bytes[20]).toBe(0x2f)
    const bits=bytes.readUInt32LE(21)
    return [(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1]
  }
  expect(chunk).toBe('VP8 ')
  expect(bytes.subarray(23,26)).toEqual(Buffer.from([0x9d,1,0x2a]))
  return [bytes.readUInt16LE(26)&0x3fff,bytes.readUInt16LE(28)&0x3fff]
}

test('verifierar det fullständiga bildunderlaget och håller reserver utanför appen',()=>{
  expect(manifest.map(([id])=>id)).toEqual(Array.from({length:80},(_,i)=>'IMG-'+String(i+1).padStart(3,'0')))
  expect(new Set(manifest.map(row=>row[6])).size).toBe(80)
  expect(mappings).toHaveLength(75)
  expect(new Set(mappings.map(row=>row[2])).size).toBe(75)
  expect(dishImages).toHaveLength(75)
  expect(readdirSync(handover+'food-reserves').sort()).toEqual(reserves.map(id=>id+'.webp'))
  let total=0
  for(const [id,, ,status,file,size,digest] of manifest){
    const isReserve=reserves.includes(id)
    expect(status).toBe(isReserve?'Godkänd reserv':'Godkänd bild')
    expect(file).toBe((isReserve?'reserv/':'food/')+id+'.webp')
    const bytes=readFileSync(isReserve?handover+'food-reserves/'+id+'.webp':'public/'+file)
    expect(bytes.length).toBe(Number(size))
    expect(bytes.length).toBeLessThan(100000)
    expect(dimensions(bytes)).toEqual([800,600])
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(digest)
    expect(foodFiles.includes(file)).toBe(!isReserve)
    expect(mappings.some(row=>row[0]===id&&row[3]===file&&row[4]===digest)).toBe(!isReserve)
    total+=bytes.length
  }
  expect(total).toBe(7796814)
})

describe('verifierade receptkopplingar',()=>{
  test.each(mappings)('%s · %s',(_id,motif,group,file)=>{
    const source=[...own,...expandedRecipes].filter(entry=>entry.dishGroup===group)
    const live=planningCatalog.filter(entry=>entry.dishGroup===group)
    expect(source).toHaveLength(group==='kyckling-i-citronsas'?2:1)
    expect(live.length).toBeGreaterThan(0)
    const expected={src:'./'+file,level:'exact'}
    for(const {recipe} of [...source,...live]){
      expect(matchFoodImage({...recipe,dishGroup:group})).toEqual(expected)
      expect(matchFoodImage({...recipe,name:'Testkocken: '+motif})).toEqual(expected)
      expect(matchFoodImage({...recipe,name:'Testkockens version',dishGroup:group})).toEqual(expected)
    }
  })
})

test('avvisar fel sorts kombination även med verifierad grupp och stabila alias',()=>{
  const salmon=planningCatalog.find(entry=>entry.dishGroup==='ugnsbakad-citronlax')!.recipe
  const vegetarian=planningCatalog.find(entry=>entry.dishGroup==='potatis-tortilla')!.recipe
  const potatoToRice=salmon.ingredients.map(i=>i.name==='potatis'?{...i,name:'ris'}:i)
  const lobsterInsteadOfSalmon=salmon.ingredients.map(i=>i.name==='laxfilé'?{...i,name:'hummer'}:i)
  for(const ingredients of [potatoToRice,lobsterInsteadOfSalmon])
    expect(matchFoodImage({...salmon,dishGroup:'ugnsbakad-citronlax',ingredients}).level).toBe('neutral')
  expect(matchFoodImage({...vegetarian,dishGroup:'potatis-tortilla',
    ingredients:[...vegetarian.ingredients,{...salmon.ingredients[0],name:'röding'}],
  }).level).toBe('neutral')
  for(const entry of planningCatalog){
    const first=matchFoodImage({...entry.recipe,dishGroup:entry.dishGroup})
    expect(matchFoodImage({...entry.recipe,dishGroup:entry.dishGroup})).toEqual(first)
    expect(reserves.some(id=>first.src.includes(id))).toBe(false)
  }
})
