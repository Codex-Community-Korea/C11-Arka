// One dedicated worker per enabled microphone. No PCM leaves the browser.
const base = '/static/vendor/'
async function load(name) {
  const r = await fetch(base+name+location.search)
  if (!r.ok) throw Error('model unavailable')
  return r.arrayBuffer()
}
async function init() {
  importScripts(base+'whisper-tiny.js'+location.search)
  const [api, data] = await Promise.all([
    load('whisper-tiny.wasm').then(wasmBinary=>TinySTT({wasmBinary,printErr:()=>{}})),
    load('ggml-tiny-q5_1.bin')
  ])
  const ptr = api._malloc(data.byteLength)
  api.HEAPU8.set(new Uint8Array(data),ptr)
  const ready = api._open_model(ptr,data.byteLength)
  api._free(ptr)
  if (!ready) throw Error('model unavailable')
  onmessage = ({data:{id,pcm,words}})=>{
    const size = Math.min(48000,Math.max(19200,pcm.length+4800))
    const ptr = api._malloc(size*4)
    try {
      api.HEAPF32.fill(0,ptr/4,ptr/4+size)
      api.HEAPF32.set(pcm.subarray(0,size-1600),ptr/4+1600)
      const width = Math.max(64,Math.ceil(size/10240)*32)
      const result = api.ccall('hear','string',['number','number','string','number'],
        [ptr,size,words.join('|'),width])
      const [word,cost] = result.trim().split('|')
      postMessage({id,word,cost:Number(cost)})
    } finally { api._free(ptr) }
  }
  postMessage({ready:true})
}
init().catch(()=>postMessage({ready:false}))
