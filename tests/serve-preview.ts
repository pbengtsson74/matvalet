import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

const prefix='/matvalet/preview/'
const root=resolve('dist-preview')
const mime:Record<string,string>={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon'}
createServer(async(req,res)=>{
  const path=new URL(req.url??'/','http://localhost').pathname
  if(path.startsWith(prefix)){
    const file=resolve(root,path.slice(prefix.length)||'index.html')
    if(file.startsWith(root+sep)){
      try {
        res.end(await readFile(file).then(data=>{
          res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'})
          return data
        }))
        return
      } catch { /* Missing preview asset. */ }
    }
  }
  res.writeHead(404).end()
}).listen(4174,'127.0.0.1')
