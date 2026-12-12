export const isPreview = import.meta.env.MODE === 'preview'
export const storagePrefix = isPreview ? 'bengtssons-preview' : 'matvalet'

export const secondTestHousehold = isPreview && new URLSearchParams(location.search).get('household')==='2'
export const scheduleKey = storagePrefix + '-schedule' + (secondTestHousehold?'-2':'')
