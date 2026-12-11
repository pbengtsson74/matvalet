export const isPreview = import.meta.env.MODE === 'preview'
export const storagePrefix = isPreview ? 'bengtssons-preview' : 'matvalet'
