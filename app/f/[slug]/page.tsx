import {notFound} from "next/navigation";
import {db} from "../../../lib/db";
import PublicForm from "../../public-form";
export const dynamic="force-dynamic";
export default async function Page({params,searchParams}:{params:Promise<{slug:string}>;searchParams:Promise<{teste?:string}>}){
  const {slug}=await params;
  if(!/^[a-f0-9-]{36}$/i.test(slug)) notFound();
  const {rows:[form]}=await db.query("SELECT f.slug,f.title,f.description,f.service,f.fields FROM forms f JOIN companies c ON c.id=f.org WHERE f.slug=$1 AND f.published AND c.active",[slug]);
  if(!form) notFound();
  return <PublicForm form={form} test={(await searchParams).teste==="1"}/>;
}
