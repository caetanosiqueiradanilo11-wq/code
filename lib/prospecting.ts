import { z } from "zod";

export const criteria = z.object({
  segment:z.string().trim().min(2).max(100),
  city:z.string().trim().min(2).max(100),
  state:z.string().regex(/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/),
});
const listing=z.object({
  id:z.string().min(1).max(150),
  name:z.string().trim().min(2).max(160),
  email:z.union([z.literal(""),z.string().trim().email().max(254)]).optional(),
  phone:z.string().regex(/^[+() .\d-]{0,30}$/).optional(),
});
export const prospectingReady=()=>Boolean(process.env.PROSPECT_API_URL&&process.env.PROSPECT_API_KEY&&process.env.PROSPECT_API_NAME);
export async function findCompanies(filters:z.infer<typeof criteria>){
  if(!prospectingReady()) throw Error("Conecte uma fonte autorizada de dados empresariais.");
  const url=new URL(process.env.PROSPECT_API_URL!);
  if(url.protocol!=="https:") throw Error("O provedor de prospecção precisa usar HTTPS.");
  for(const [key,value] of Object.entries(filters)) url.searchParams.set(key,value);
  const result=await fetch(url,{headers:{Authorization:"Bearer "+process.env.PROSPECT_API_KEY},signal:AbortSignal.timeout(10000),redirect:"error",cache:"no-store"});
  if(!result.ok) throw Error("Provedor de prospecção indisponível.");
  return {provider:process.env.PROSPECT_API_NAME!,queried:new Date().toISOString(),rows:z.array(listing).max(100).parse(await result.json())};
}
