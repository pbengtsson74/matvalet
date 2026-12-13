import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { groceries } from '../../supabase/functions/_shared/domain.ts'
import { recipePricing } from '../../supabase/functions/_shared/pricing.ts'
import { foodImage } from '../food'
import { allergenReview, approvedRecipes, catalog, ingredientLabel, pilotRecipe, restrictionMatches, reviewTransition, sources, validateEntry, type CatalogEntry, type ReviewState } from '../../supabase/functions/_shared/catalog/catalog.ts'
import '../style.css'
import './pilot.css'
import { planningEntries } from '../../supabase/functions/_shared/catalog/planner.ts'

const quantity=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2})
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:0})
const reviewLabels:Record<ReviewState,string>={approved:'Godkänd',pending:'Utkast',rejected:'Avvisad',withdrawn:'Avpublicerad'}
const expanded=new URLSearchParams(location.search).get('expanded')==='1'
const initialEntries=expanded?planningEntries:catalog
const latest=approvedRecipes(initialEntries)

function Pilot(){
  const [entries,setEntries]=useState(initialEntries)
  const [id,setId]=useState(latest[0].id)
  const revisions=entries.filter(entry=>entry.id===id).sort((a,b)=>b.version-a.version)
  const [version,setVersion]=useState<number>()
  const entry=revisions.find(revision=>revision.version===version)??revisions[0]
  const [portions,setPortions]=useState<number>()
  const [exclusions,setExclusions]=useState('')
  const [notice,setNotice]=useState('')
  const [search,setSearch]=useState('')
  const recipe=pilotRecipe(entry,portions??entry.recipe.portions)
  const blocked=restrictionMatches(entry,exclusions.split(','))
  const review=allergenReview(recipe.ingredients)
  const source=sources[entry.source]
  const available=approvedRecipes(entries)
  const summary=groceries([{day:0,portions:recipe.portions,proposal:entry.id,reason:''}],[{id:entry.id,slot:0,day:0,recipe}])
  const errors=validateEntry(entry)

  function setStatus(next:ReviewState){
    if(!reviewTransition(entry.status,next)||(next==='approved'&&errors.length)) return
    setEntries(previous=>previous.map(revision=>revision===entry?{...revision,status:next}:revision))
    setNotice('Teststatus för version '+entry.version+': '+reviewLabels[next]+'.')
  }
  function draft(){
    const next:CatalogEntry={...entry,status:'pending',version:revisions[0].version+1}
    setEntries(previous=>[...previous,next])
    setVersion(next.version)
    setNotice('Ett utkast skapades för lokal granskning.')
  }
  return <main className="catalog-pilot">
    <header className="catalog-header">
      <a href="./">Till Matvalets förhandsvisning</a>
      <h1>Receptkatalog</h1>
      <p>{expanded?'Matvalet v1.1.0':'MAT-020'} · {available.length} godkända recept. Piloten används för granskning inför veckoplaneringen.</p>
    </header>
    <div className="catalog-grid">
      <aside className="panel catalog-nav" aria-label="Pilotens recept">
        <h2>Recept</h2>
        {expanded&&<label>Sök recept<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Namn eller kategori"/></label>}
        {latest.filter(item=>[item.recipe.name,item.recipe.category,...item.recipe.tags].join(' ').toLocaleLowerCase('sv').includes(search.trim().toLocaleLowerCase('sv'))).map(item=><button type="button" className="nav-link" aria-current={item.id===id?'true':undefined} key={item.id} onClick={()=>{
          setId(item.id);setVersion(undefined);setPortions(undefined);setNotice('')
        }}>{item.recipe.name}</button>)}
      </aside>
      <article className="panel catalog-detail">
        <header className="catalog-recipe">
          <div>
            <p className="eyebrow">{recipe.category} · {recipe.minutes} min · Version {entry.version}</p>
            <h2>{recipe.name}</h2>
            <p>{recipe.description}</p>
          </div>
          {entry.image==='local-category'&&<figure className="food-photo"><img src={foodImage(recipe)} alt=""/><figcaption>Lokal exempelbild</figcaption></figure>}
        </header>
        <div className="catalog-controls">
          <label>Portioner<select value={recipe.portions} onChange={event=>setPortions(Number(event.target.value))}>
            {Array.from({length:12},(_,i)=><option key={i+1}>{i+1}</option>)}
          </select></label>
          <div><strong>Ca {money.format(recipe.pricing.total)}</strong> totalt · ca {money.format(recipe.pricing.total/recipe.portions)} per portion
            <p className="form-note">Uppskattat för förbrukad mängd enligt Matvalets interna prisbok. Hela förpackningar kan kosta mer.</p>
          </div>
        </div>
        <section className="catalog-safety">
          <h3>Allergener och uteslutningar</h3>
          <p>Identifierat i receptet: {review.contains.join(', ')||'inga deklarerade i de angivna råvarorna'}.</p>
          {review.verify.length>0&&<p>Kontrollera särskilt för: {review.verify.join(', ')}.</p>}
          <p>Kontrollera alltid varornas märkning, även spår av allergener.</p>
          <label>Prova uteslutningar<input value={exclusions} onChange={e=>setExclusions(e.target.value)} placeholder="Till exempel mjölk, gul lök"/></label>
          {exclusions.trim()&&<p role="status">{blocked.length?'Spärrat i provet: '+blocked.join(', '):'Inga träffar i pilotens granskade data. Kontrollera alltid märkningen.'}</p>}
        </section>
        <h3>Ingredienser</h3>
        <ul className="ingredients">{recipe.ingredients.map((item,index)=><li key={index}><span>{ingredientLabel(item)}</span><strong>{quantity.format(item.amount)} {item.unit}</strong></li>)}</ul>
        <h3>Tillagning</h3>
        <ol className="cooking-steps">{recipe.steps.map(step=><li key={step}>{step}</li>)}</ol>
        <details className="recipe-extra"><summary>Handlingslista för {recipe.portions} portioner</summary>
          <ul className="ingredients">{summary.map(item=><li key={item.key}><span>{ingredientLabel(item)} · {item.group}</span><strong>{quantity.format(item.amount)} {item.unit}</strong></li>)}</ul>
          <p>Uppskattad kostnad för listans mängder: ca {money.format(recipePricing(summary).total)}.</p>
        </details>
        <section className="catalog-review">
          <h3>Källa och granskning</h3>
          <dl>
            <dt>Källa</dt><dd>{source.url?<a href={source.url}>{source.name}</a>:source.name}</dd>
            <dt>Licens</dt><dd>{source.licenseUrl?<a href={source.licenseUrl}>{source.license}</a>:source.license}</dd>
            <dt>Attribuering</dt><dd>{source.credit}</dd>
            <dt>Originalrevision</dt><dd>{source.url?<a href={entry.sourceRevision}>Wikibooks revision 21243</a>:entry.sourceRevision}</dd>
            <dt>Bild</dt><dd>{entry.image==='local-category'?'Godkänd lokal kategoribild för Matvalet':'Ingen bild från källan används'}</dd>
            <dt>Recept-ID och rättgrupp</dt><dd>{entry.id} · {entry.dishGroup}</dd>
            <dt>Granskningsdatum</dt><dd>{entry.reviewedAt}</dd>
          </dl>
          <p>{entry.note}</p>
          <p>Grundreceptet ger {entry.recipe.portions} portioner.</p>
          <label>Version<select value={entry.version} onChange={e=>setVersion(Number(e.target.value))}>{revisions.map(item=><option key={item.version} value={item.version}>{item.version} · {reviewLabels[item.status]}</option>)}</select></label>
          <p role="status">{notice||reviewLabels[entry.status]}</p>
          {!!errors.length&&<ul>{errors.map(error=><li key={error}>{error}</li>)}</ul>}
          <details className="recipe-extra"><summary>Prova granskningsbeslut</summary>
            <p>Testbeslut gäller i den här fliken till nästa omladdning.</p>
            <div className="settings-actions">
              <button className="secondary" onClick={draft}>Skapa testutkast</button>
              {reviewTransition(entry.status,'approved')&&<button className="primary" disabled={!!errors.length} onClick={()=>setStatus('approved')}>Godkänn utkast</button>}
              {reviewTransition(entry.status,'rejected')&&<button className="secondary" onClick={()=>setStatus('rejected')}>Avvisa utkast</button>}
              {reviewTransition(entry.status,'withdrawn')&&<button className="secondary" onClick={()=>setStatus('withdrawn')}>Avpublicera version</button>}
            </div>
          </details>
        </section>
      </article>
    </div>
  </main>
}

createRoot(document.getElementById('root')!).render(<Pilot/>)
