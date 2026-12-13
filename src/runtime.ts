export const isPreview = import.meta.env.MODE === 'preview'
export const isStaging = import.meta.env.MODE === 'staging'
export const storagePrefix = isPreview ? 'bengtssons-preview' : isStaging ? 'staging-matvalet' : 'matvalet'

export const previewViewerKey=storagePrefix+'-household-simulation-viewer'
export function previewViewer():{household:number;id:string}|null {
  if(!isPreview) return null
  try {return JSON.parse(sessionStorage.getItem(previewViewerKey)??'null')} catch {return null}
}

const requestedHousehold=isPreview?new URLSearchParams(location.search).get('household')??String(previewViewer()?.household??1):'1'
const householdNumber=Number(requestedHousehold)
export const previewHousehold=Number.isSafeInteger(householdNumber)&&householdNumber>0?householdNumber:1
export const suffixForHousehold=(household:number)=>household===1?'':'-'+household
export const householdSuffix=suffixForHousehold(previewHousehold)
export const exampleKeyForHousehold=(household:number)=>storagePrefix+'-example-v1'+suffixForHousehold(household)
export const scheduleKeyForHousehold=(household:number)=>storagePrefix+'-schedule'+suffixForHousehold(household)
export const scheduleKey=scheduleKeyForHousehold(previewHousehold)
