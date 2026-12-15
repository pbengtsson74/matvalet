import {useState} from 'react'
import type {Recipe} from '../supabase/functions/_shared/domain.ts'
import {foodImage,fallbackFood} from './food'
import neutral from '../public/food/neutral.svg?raw'

const inlineNeutral = 'data:image/svg+xml,'+encodeURIComponent(neutral)

function Photo({source,label}:{source:string;label:string}) {
  const [failed,setFailed]=useState(false)
  const [unavailable,setUnavailable]=useState(false)
  return <figure className="food-photo">
    {!unavailable&&<img src={failed?inlineNeutral:source} alt="" width={344} height={344} loading="lazy" decoding="async"
      onError={()=>failed?setUnavailable(true):setFailed(true)}/>}
    <figcaption>{failed||source===fallbackFood?'Illustration':label}</figcaption>
  </figure>
}

export function FoodPhoto({recipe,label='Exempelbild'}:{recipe:Recipe;label?:string}) {
  const source=foodImage(recipe)
  return <Photo key={source} source={source} label={label}/>
}
