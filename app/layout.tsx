import "./style.css";
export const metadata = {title:"Maximus Leads",description:"Captação, atendimento e vendas em um só lugar."};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
