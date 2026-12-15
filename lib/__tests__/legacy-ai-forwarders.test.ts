/** @jest-environment node */
import { NextRequest } from 'next/server'
let mockUser: {id:string}|null
let mockRole: string
let mockSession: {access_token:string}|null
const mockInsert = jest.fn()
const mockUpload = jest.fn(async()=>({error:null}))
jest.mock('@supabase/ssr',()=>({createServerClient:()=>({auth:{getSession:async()=>({data:{session:mockSession}}),getUser:async()=>({data:{user:mockUser}})}})}))
jest.mock('@supabase/supabase-js',()=>({createClient:()=>({auth:{getUser:async()=>({data:{user:mockUser},error:null})}})}))
// FINSEC closeout: the templates route uses the shared gate (exercised for real in __tests__/api/finsec-closeout-auth-tenant.test.ts).
jest.mock('@/lib/security',()=>({requireAuth:async()=>{const {NextResponse}=jest.requireActual('next/server');return mockUser?{user:mockUser}:{response:NextResponse.json({error:'Unauthorized'},{status:401})}},userClient:()=>({
 from:(table:string)=>table==='profiles'?{select:()=>({eq:()=>({single:async()=>({data:{role:mockRole}})})})}:{insert:mockInsert},
 storage:{from:()=>({upload:mockUpload})}
})}))
jest.mock('pdf-lib',()=>({PDFDocument:{load:async()=>({getForm:()=>({getFields:()=>[{getName:()=> 'Buyer',constructor:{name:'PDFTextField'}}]})})}}))
import { POST as chat } from '@/app/api/ai/chat/route'
import { POST as closeiq } from '@/app/api/closeiq/ai/route'
import { POST as templates } from '@/app/api/closeiq/templates/route'
import { heldDecemberEdition } from '@/lib/closeiq/december-form-intake'
import { VAULT_API_URL } from '@/lib/vault-client'
function request(body:unknown,token='Bearer caller') {
 return new NextRequest('http://localhost/api',{method:'POST',headers:{authorization:token},body:JSON.stringify(body)})
}
function upload(token='Bearer caller', overrides:Record<string,unknown>={}) {
 const req=request({},token)
 const values:Record<string,unknown>={file:{name:'offer.pdf',arrayBuffer:async()=>new ArrayBuffer(2)},name:'Offer',slug:'offer',...overrides}
 req.formData=jest.fn(async()=>({get:(key:string)=>values[key]??null})) as any
 return req
}
beforeEach(()=>{
 jest.clearAllMocks();mockUser={id:'user'};mockRole='broker';mockSession=null;
 global.fetch=jest.fn(async()=>new Response(JSON.stringify({buyer_name:'Buyer'}),{status:200})) as any
 mockInsert.mockReturnValue({select:()=>({single:async()=>({data:{id:'template'},error:null})})})
})
describe.each([
 ['chat',chat,{message:'hi'},'/ai/legacy/chat'],
 ['closeiq',closeiq,{action:'parse_voice',transcript:'cash'},'/ai/legacy/closeiq'],
] as const)('%s forwarder',(_name,route,body,path)=>{
 it('forwards caller token and exact body and returns Vault JSON',async()=>{
  const res=await route(request(body));expect(res.status).toBe(200);expect(await res.json()).toEqual({buyer_name:'Buyer'})
  expect(fetch).toHaveBeenCalledWith(VAULT_API_URL+path,expect.objectContaining({method:'POST',headers:expect.objectContaining({Authorization:'Bearer caller'}),body:JSON.stringify(body)}))
 })
 it('passes Vault 503 and its error shape unchanged',async()=>{
  ;(fetch as jest.Mock).mockResolvedValue(new Response(JSON.stringify({error:'unavailable'}),{status:503}))
  const res=await route(request(body));expect(res.status).toBe(503);expect(await res.json()).toEqual({error:'unavailable'})
 })
 it('returns unauthenticated without contacting Vault',async()=>{
  const res=await route(request(body,''));expect(res.status).toBe(401);expect(fetch).not.toHaveBeenCalled()
 })
 it('forwards a portal cookie session as Bearer',async()=>{
  mockSession={access_token:'cookie-token'};await route(request(body,''))
  expect(fetch).toHaveBeenCalledWith(VAULT_API_URL+path,expect.objectContaining({headers:expect.objectContaining({Authorization:'Bearer cookie-token'})}))
 })
})
describe('template mapping forwarder inside upload',()=>{
 it('keeps upload response and persists suggested mapping from Vault',async()=>{
  const res=await templates(upload());expect(res.status).toBe(200);expect((await res.json()).suggested_mapping).toEqual({buyer_name:'Buyer'})
  expect(fetch).toHaveBeenCalledWith(VAULT_API_URL+'/ai/legacy/template-mapping',expect.objectContaining({headers:expect.objectContaining({Authorization:'Bearer caller'}),body:expect.any(String)}))
  const body=JSON.parse((fetch as jest.Mock).mock.calls[0][1].body)
  expect(body.pdfFieldNames).toEqual(['Buyer']);expect(body.offerDataKeys).toContain('buyer_name')
  expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({field_mapping:{buyer_name:'Buyer'}}))
 })
 it.each(['FloridaRealtors-FloridaBar-8','FloridaBar-ASIS-8','RCD-9','SPDR-5','CAOT-3','CRSP17x','VAC-16','VLLA-6','CL-12'])(
  'holds disclosed edition %s before storage, mapping or activation',async edition=>{
   const response=await templates(upload(undefined,{form_version:edition}))
   expect(response.status).toBe(409)
   expect(await response.json()).toMatchObject({code:'DECEMBER_EDITION_INTAKE_HELD'})
   expect(mockUpload).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();expect(mockInsert).not.toHaveBeenCalled()
 })
 it('recognizes the publisher filename and a separately entered form family and version',async()=>{
  for(const args of [{file:{name:'Blank_FRBAR_FloridaBar-8_2026-12-07.pdf',arrayBuffer:async()=>new ArrayBuffer(2)}},{slug:'far-bar-as-is',form_version:'8'}]){
   expect((await templates(upload(undefined,args))).status).toBe(409)
  }
  expect(mockUpload).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled()
 })
 it('retains unrelated and earlier edition intake',async()=>{
  for(const version of ['CL-11','VAC-160','CRSP-17','FAR-BAR-AS-IS-7x']){
   expect((await templates(upload(undefined,{form_version:version}))).status).toBe(200)
  }
  expect(mockUpload).toHaveBeenCalledTimes(4)
 })
 it('recognizes the original and reconciled alternate source despite a changed label',()=>{
  for(const fingerprint of ['ea433e45c35baaf267704d0d15ebb71fd56223b661bbf15bb8fce1680ac8ef8a','1f0279877889c79b617643f8f46f52fdc0e0fc05b50b338f4c5b8d783d1d4ba3']){
   expect(heldDecemberEdition(fingerprint,['renamed.pdf'])).toBe('FloridaBar-8')
  }
 })
 it('preserves optional mapping fallback when Vault is 503',async()=>{
  ;(fetch as jest.Mock).mockResolvedValue(new Response('{}',{status:503}))
  const res=await templates(upload());expect(res.status).toBe(200);expect((await res.json()).suggested_mapping).toEqual({})
 })
 it('rejects unauthenticated upload',async()=>{
  mockUser=null;expect((await templates(upload(''))).status).toBe(401);expect(fetch).not.toHaveBeenCalled();expect(mockInsert).not.toHaveBeenCalled()
 })
 it('rejects denied role before upload or AI',async()=>{
  mockRole='admin';expect((await templates(upload())).status).toBe(403);expect(fetch).not.toHaveBeenCalled();expect(mockInsert).not.toHaveBeenCalled()
 })
})
