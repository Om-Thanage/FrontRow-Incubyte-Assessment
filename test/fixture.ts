import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {once} from "node:events"
import type {TestContext} from "node:test"
import {createApp} from "../server/app.ts"

export const credentials = {email:"fan@example.test",password:"safe-test-pw"}
export const admin = {email:"staff@example.test",password:"admin-test-pw"}

export async function fixture(t:TestContext){
  const dir=mkdtempSync(join(tmpdir(),"frontrow-"))
  const file=join(dir,"tickets.sqlite")
  let time=Date.parse("2030-02-01T00:00:00Z")
  const {app,db}=createApp(file,()=>time,admin)
  const server=app.listen(0,"127.0.0.1")
  await once(server,"listening")
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve))
    db.close()
    rmSync(dir,{recursive:true,force:true})
  })
  const address=server.address()
  if(!address || typeof address==="string") throw Error("Missing port")
  async function request(path:string,body?:unknown,token="",method=body===undefined?"GET":"POST",key=""){
    const response=await fetch("http://127.0.0.1:"+address.port+"/api"+path,{
      method,headers:{"Content-Type":"application/json",authorization:"Bearer "+token,...(key?{"Idempotency-Key":key}:{})},
      body:JSON.stringify(body)
    })
    return {status:response.status,data:await response.json()}
  }
  return {request,db,file,setTime:(value:string)=>time=Date.parse(value)}
}
