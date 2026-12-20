// Shared dotted targets use the same mirrored 128 × 80 space as Vision.
const paths = {
  rest:'M46 31a18 22 0 1 0 36 0a18 22 0 1 0 -36 0 M23 79Q26 57 49 57M105 79Q102 57 79 57',
  left:'M5 41h35v33H5Z M22 67V46m-8 8 8-8 8 8',
  right:'M88 41h35v33H88Z M105 67V46m-8 8 8-8 8 8',
  bunny:'M20 42q0-20 22-12l10 6-13 4 12 5-14 8Q20 57 20 42Z M108 42q0-20-22-12L76 36l13 4-12 5 14 8Q108 57 108 42Z M43 59h42M50 54l-7 5 7 5M78 54l7 5-7 5',
  send:'M36 54l-9-22 8-13 8 10 5-11 6 18-5 18Z M92 54l9-22-8-13-8 10-5-11-6 18 5 18Z M64 51V6m-9 10 9-10 9 10',
  carrot:'M16 10V41H47 M81 30H112V62 M9 18l7-8 7 8 M105 54l7 8 7-8',
  flip:'M16 62V30H47 M81 41H112V10 M9 54l7 8 7-8 M105 18l7-8 7 8',
  clap:'M5 54H42L32 44M42 54 32 64 M123 54H86L96 44M86 54 96 64 M64 37v-9M54 40 48 31M74 40 80 31 M48 70Q64 25 80 70Z',
  rise:'M44 22V4H84V22Z M64 62V29M49 44 64 29 79 44',
  voice:'M39 39Q28 51 39 63M29 33Q14 51 29 69M89 39Q100 51 89 63M99 33Q114 51 99 69M50 51Q64 40 78 51Q64 65 50 51Z',
  fingers:'M13 75 4 47Q4 42 10 45L15 52 10 24Q11 19 16 21L21 41 20 13Q24 8 27 14L28 42 32 19Q38 16 38 21L35 46 42 33Q48 32 46 39L36 75Z',
}
paths.place = paths.left + paths.right
export function outline(svg, key) {
  if (svg.dataset.pose === key) return
  svg.dataset.pose = key
  svg.querySelector('path').setAttribute('d', paths[key] || paths.rest)
}
function cue(s,id) {
  if (!s || s.phase !== 'play' || !s.prompts[id]?.length) return ['rest',s?.phase==='choose' ? '게임 선택' : '준비']
  const g = s.g
  if (s.game === 0) return ['clap','박자에 박수']
  if (s.game === 8) return ['clap','박수 / 숫자 터치']
  if (s.game === 2) return ['rise','일어서기']
  if (s.game === 4 && g.stage === 'place') {
    const sides = s.prompts[id]
    if (sides.length === 2) return ['place','한 손씩 올려요']
    return sides[0][0] === 'left' ? ['left','왼손 올리기'] : ['right','오른손 올리기']
  }
  if (s.game === 4 && g.stage === 'count') return g.sides[0]==='왼손' ? ['left','왼손 위로'] : ['right','오른손 위로']
  if (s.game === 5) return ['fingers','손가락 펴기']
  if (s.game === 7 && g.step === 2) return g.bunny===id ? ['bunny','내 쪽 오므리기 ×2'] : [(s.now-s.start)<g.beat?'carrot':'flip','ㄴ ㄱ 교대로']
  if (s.game === 7 && g.step === 4) return ['send','상대 쪽 오므리기 ×2']
  return ['rest','버튼 터치']
}

export function cameraRail(canvas, box) {
  const rail=document.getElementById('cameras'), local=document.getElementById('selfCam')
  const peers=new Map()
  const badge=local.querySelector('b'), label=local.querySelector('span')
  local.prepend(canvas)
  let last=0, sharing=false, relay
  function remove(id) {
    peers.get(id)?.tile.remove()
    peers.delete(id)
  }
  function receive(msg,room) {
    const user=room?.players.find(p=>p.id===msg.from)
    if (!user || !msg.frame) return remove(msg.from)
    if (typeof msg.frame!=='string' || msg.frame.length>12000) return
    if (!peers.has(user.id)) {
      const tile=document.createElement('div'), img=new Image(), tag=document.createElement('b')
      tag.textContent=user.name
      img.alt=user.name+' 카메라'
      tile.append(img,tag)
      tile.style.order=room.players.indexOf(user)+1
      rail.append(tile)
      peers.set(user.id,{tile,img})
    }
    const peer=peers.get(user.id)
    peer.at=performance.now()
    peer.img.src='data:image/jpeg;base64,'+msg.frame
  }
  function halt(){
    if (sharing) relay(null)
    sharing=false
    local.hidden=true
  }
  function clear(){
    halt()
    for (const id of peers.keys()) remove(id)
    rail.hidden=true
  }
  function update(t, s, id, active, room, send, fresh) {
    relay=send
    for (const [key,peer] of peers)
      if (!room?.players.some(p=>p.id===key) || t-peer.at>1800) remove(key)
    const share=!!(active && room && box.checked)
    if (!share && sharing) halt()
    sharing=share
    local.hidden=!active
    rail.hidden=!active && !peers.size
    if (rail.hidden) return
    const count=peers.size+Number(active)
    rail.style.setProperty('--tiles', count)
    if (!active) return
    const [pose,title]=cue(s,id)
    outline(local.querySelector('svg'),pose)
    if(label.textContent!==title) label.textContent=title
    const text=share?'공유 중':'나'
    if(badge.textContent!==text) badge.textContent=text
    if (share && fresh && t-last>=180) {
      last=t
      const data=canvas.toDataURL('image/jpeg',.57).split(',')[1]
      if (data.length<=12000) send(data)
    }
  }
  box.onchange=()=>{ if(!box.checked) halt() }
  return { update, receive, halt, clear }
}
