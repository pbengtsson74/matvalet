export const isPreview = import.meta.env.MODE === 'preview'
export const storagePrefix = isPreview ? 'bengtssons-preview' : 'matvalet'

const requestedHousehold=isPreview?new URLSearchParams(location.search).get('household')??'1':'1'
export const previewHousehold=/^(?:[1-9]|10)$/.test(requestedHousehold)?Number(requestedHousehold):1
export const householdSuffix=previewHousehold===1?'':'-'+previewHousehold
export const scheduleKey=storagePrefix+'-schedule'+householdSuffix
