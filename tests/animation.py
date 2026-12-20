"""Run against a local game server with Playwright Chromium."""
import os

from playwright.sync_api import sync_playwright

CHECK = """async () => {
  const T = await import('/static/vendor/three.module.min.js')
  const {actor} = await import('/static/actors.js')
  for (let role = 0; role < 6; role++) {
    const seat = new T.Group(), cup = new T.Group(), v = new T.Vector3()
    cup.scale.setScalar(.88)
    const a = await actor(role, seat)
    seat.add(a.model, cup)
    const node = name => a.model.getObjectByName(name)
    const skin = node('skin'), attr = skin.geometry.attributes
    const check = (ok, msg) => { if (!ok) throw Error(role + ': ' + msg) }
    check(attr.faceUV.count === attr.position.count, 'face UV')
    check(skin.geometry.index.count >= 60000*3, 'HD skin missing')
    check(skin.geometry.morphAttributes.position.length===6, 'expression tracks')
    const fingers = []
    for (let i = 0; i < attr.skinIndex.count; i++) {
      if (skin.skeleton.bones[attr.skinIndex.getX(i)].name.startsWith('finger')) fingers.push(i)
    }
    check(fingers.length, 'finger geometry')
    const hair = node('locks').morphTargetInfluences
    for (const angle of [-.3, 1.3]) {
      const pose = (i, extra) => {
        a.pose(1000+i*20,20,angle,cup,{out:false,active:true,look:0,speech:0,
          celebrate:-1,shot:-1,point:-1,clap:-1,good:-1,toast:-1,delay:0,drunk:0,...extra})
        seat.updateMatrixWorld(true)
        check(hair.every(Number.isFinite), 'hair')
      }
      for(let i=0;i<100;i++) pose(i,{})
      const min = Math.min(...fingers.map(i => skin.getVertexPosition(i,v).applyMatrix4(skin.matrixWorld).y))
      check(min > -.025 && min < .06, 'rest height '+min)
      let peak = 0
      for(let i=100;i<140;i++){
        pose(i,{look:.8,speech:.6})
        peak = Math.max(peak,Math.abs(hair[0]))
      }
      check(peak > .01 && Math.abs(hair[0]) < peak, 'hair response')
      for(let i=0;i<=15;i++) pose(140+i,{point:20*i})
      check(a.freeHand.y > .85 && a.freeHand.z > 1.42, 'pointing reach')
      for(let i=16;i<=35;i++) pose(140+i,{point:20*i})
      check(a.freeHand.y < .35, 'return to table')
      for(const sign of [-1,1]){
        pose(175,{point:290,aimAngle:.96*sign})
        check(a.freeHand.x*sign>.8,'point direction '+a.freeHand.x)
      }
      const whole=skin.geometry
      pose(175,{firstPerson:true})
      check(skin.geometry.index.count>5000 && skin.geometry.index.count<whole.index.count,'first person arms')
      check(!node('eyes').visible,'eyes in camera')
      pose(175,{berry:.15})
      check(skin.geometry===whole && node('eyes').visible,'full model restored')
      check(skin.morphTargetInfluences[3]>.3,'berry syllable')
      for(let j=0;j<20;j++) pose(175,{berry:2})
      check(skin.morphTargetInfluences[3]<.05,'berry rest')
      const wrist = side => node('wrist_'+side).getWorldPosition(new T.Vector3())
      for(const sign of [-1,1]){
        pose(175,{gesture:'send',gestureAge:260,aimAngle:sign*.8})
        for(const side of ['L','R']){
          const w=wrist(side)
          check(w.x*sign>.4 && w.z>.5,'bunny reach '+[sign,side,w.x,w.z])
        }
      }
      for (const kind of ['bunny','send']) {
        for (const side of ['L','R']) {
          const finger=node('finger3-2_'+side)
          const bends=[130,260,380].map(age=>{
            pose(175,{gesture:kind,gestureAge:age})
            return Math.abs(finger.rotation.y)
          })
          check(bends[0]>bends[1]+.25 && bends[2]>bends[1]+.25,'two squeezes '+kind+' '+bends)
        }
      }
      const elbows=()=>['L','R'].map(side=>wrist(side).y-node('lowerarm01_'+side).getWorldPosition(new T.Vector3()).y)
      pose(175,{gesture:'carrot',gestureAge:145})
      const before=elbows()
      const gap = () => wrist('L').y-wrist('R').y
      const first=gap()
      pose(175,{gesture:'carrot',gestureAge:350})
      check(first*gap()<-.06,'carrot beats '+[first,gap()])
      const after=elbows()
      check(before[0]*before[1]<0 && before.every((v,i)=>v*after[i]<0),'opposite forearms '+[before,after])
      pose(175,{leaning:1,palms:[{weight:1,y:.5,x:.095,z:3.2},{weight:1,y:.93,x:-.095,z:3.2}]})
      check(wrist('L').z>3 && wrist('R').z>3 && gap()<-.25,'stack '+[wrist('L').z,wrist('R').z,gap()])
      for(const firstPerson of [true,false]){
        for(let k=0;k<12;k+=2){
          const palms=[0,1].map(i=>({weight:1,x:i?-.095:.095,y:.147+(k+i)*.135,z:3.66}))
          pose(175,{firstPerson,leaning:1,palms})
          for(const [i,side] of ['L','R'].entries()){
            const {x,y,z}=palms[i]
            check(wrist(side).distanceTo(new T.Vector3(x,y,z))<.01,'hand did not reach level '+(k+i+1))
          }
        }
      }
      for(let j=0;j<20;j++) pose(175,{})
      // Run the actual capture in 20 ms increments, including the reach and release.
      const elbow = node(angle<0?'lowerarm01_L':'lowerarm01_R')
      let previous, peakLift=0, peakStep=0
      for(let frame=0;frame<=90;frame++){
        pose(176+frame,{shot:frame*20})
        const q=elbow.getWorldPosition(new T.Vector3())
        if(previous) peakStep=Math.max(peakStep,q.distanceTo(previous))
        previous=q
        peakLift=Math.max(peakLift,cup.position.y)
      }
      check(peakStep<.26,'elbow discontinuity '+peakStep)
      check(peakLift>1.2 && cup.position.y<.04,'lift and release')
      pose(267,{shot:830})
      const female = [0,3,4].includes(role)
      const mouth = node('head').localToWorld(new T.Vector3(0,female ? -.287 : -.23,female ? .99 : 1.05))
      const rim = cup.localToWorld(v.set(0,.32,-.146))
      check(rim.distanceTo(mouth)<.005, 'cup rim '+rim.distanceTo(mouth))
      const high = node('head').getWorldPosition(v).y
      for(let i=268;i<368;i++) pose(i,{out:true})
      check(node('head').getWorldPosition(v).y < high-.1, 'slump')
    }
  }
}"""

if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--enable-unsafe-swiftshader"])
        page = browser.new_page()
        page.goto(os.environ.get("BASE", "http://127.0.0.1:8641"))
        page.evaluate(CHECK)
        browser.close()
        print("6 actors, both hands OK")
