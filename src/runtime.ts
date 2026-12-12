export const isPreview = import.meta.env.MODE === 'preview'
export const storagePrefix = isPreview ? 'bengtssons-preview' : 'matvalet'

export const previewViewerKey=storagePrefix+'-household-simulation-viewer'
export function previewViewer():{household:number;id:string}|null {
  if(!isPreview) return null
  try {return JSON.parse(sessionStorage.getItem(previewViewerKey)??'null')} catch {return null}
}

const requestedHousehold=isPreview?new URLSearchParams(location.search).get('household')??String(previewViewer()?.household??1):'1'
export const previewHousehold=/^(?:[1-9]|10)$/.test(requestedHousehold)?Number(requestedHousehold):1
export const householdSuffix=previewHousehold===1?'':'-'+previewHousehold
export const scheduleKey=storagePrefix+'-schedule'+householdSuffix
